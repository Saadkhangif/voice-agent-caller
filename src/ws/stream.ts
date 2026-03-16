import http from 'http';
import WebSocket, { WebSocketServer } from 'ws';
import prisma from '../db/prisma';
import { transcribeAudio, chat, textToSpeech } from '../services/openaiService';

// ITU-T G.711 μ-law bias constant
const MULAW_BIAS = 33;

interface TwilioMessage {
  event: string;
  streamSid?: string;
  start?: {
    callSid: string;
    streamSid: string;
    accountSid: string;
    tracks: string[];
  };
  media?: {
    track: string;
    chunk: string;
    timestamp: string;
    payload: string;
  };
  stop?: {
    accountSid: string;
    callSid: string;
  };
}

function mulawToLinear(mulawSample: number): number {
  const inverted = ~mulawSample & 0xff;
  const sign = inverted & 0x80;
  const exponent = (inverted >> 4) & 0x07;
  const mantissa = inverted & 0x0f;
  let sample = ((mantissa << 1) + MULAW_BIAS) << (exponent + 2);
  if (sign) sample = -sample;
  return sample;
}

function linearToMulaw(sample: number): number {
  const MAX = 32767;
  const sign = sample < 0 ? 0x80 : 0;
  if (sample < 0) sample = -sample;
  if (sample > MAX) sample = MAX;
  sample += MULAW_BIAS;
  let exponent = 7;
  let mask = 0x4000;
  while (exponent > 0 && !(sample & mask)) {
    exponent--;
    mask >>= 1;
  }
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

function decodeBase64Mulaw(base64: string): Buffer {
  const mulaw = Buffer.from(base64, 'base64');
  const pcm = Buffer.alloc(mulaw.length * 2);
  for (let i = 0; i < mulaw.length; i++) {
    const linear = mulawToLinear(mulaw[i]);
    pcm.writeInt16LE(linear, i * 2);
  }
  return pcm;
}

function encodePcmToMulaw(pcm: Buffer): Buffer {
  const mulaw = Buffer.alloc(pcm.length / 2);
  for (let i = 0; i < mulaw.length; i++) {
    const sample = pcm.readInt16LE(i * 2);
    mulaw[i] = linearToMulaw(sample);
  }
  return mulaw;
}

export function handleStreamUpgrade(server: http.Server): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    if (request.url === '/twilio/stream') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket) => {
    let callSid: string | null = null;
    let streamSid: string | null = null;
    let jobId: string | null = null;
    const audioChunks: Buffer[] = [];
    const conversationHistory: { role: 'user' | 'assistant'; content: string }[] = [];
    let processingAudio = false;
    // Process every 50 media packets (~1 second at 8 kHz μ-law, 20 ms frames)
    const CHUNK_THRESHOLD = parseInt(process.env.AUDIO_CHUNK_THRESHOLD || '50', 10);

    ws.on('message', async (data: WebSocket.RawData) => {
      try {
        const message = JSON.parse(data.toString()) as TwilioMessage;

        switch (message.event) {
          case 'connected':
            console.log('Twilio Media Stream connected');
            break;

          case 'start':
            if (message.start) {
              callSid = message.start.callSid;
              streamSid = message.start.streamSid;
              console.log(`Stream started for call ${callSid}`);
              const job = await prisma.callJob.findFirst({
                where: { twilioCallSid: callSid },
              });
              if (job) {
                jobId = job.id;
              }
            }
            break;

          case 'media':
            if (message.media && !processingAudio) {
              const pcmChunk = decodeBase64Mulaw(message.media.payload);
              audioChunks.push(pcmChunk);

              if (audioChunks.length >= CHUNK_THRESHOLD) {
                processingAudio = true;
                // Drain accumulated chunks; processingAudio flag prevents new chunks
                // from being processed concurrently while this batch is in flight.
                const pcmBuffer = Buffer.concat(audioChunks.splice(0));

                try {
                  const transcript = await transcribeAudio(pcmBuffer);
                  console.log(`User: ${transcript}`);

                  if (jobId) {
                    await prisma.transcriptLine.create({
                      data: { jobId, role: 'user', text: transcript },
                    });
                  }

                  conversationHistory.push({ role: 'user', content: transcript });

                  const responseText = await chat([
                    { role: 'system' as const, content: 'You are a helpful outbound voice agent.' },
                    ...conversationHistory,
                  ]);

                  console.log(`Agent: ${responseText}`);
                  conversationHistory.push({ role: 'assistant', content: responseText });

                  if (jobId) {
                    await prisma.transcriptLine.create({
                      data: { jobId, role: 'assistant', text: responseText },
                    });
                    await prisma.agentMessage.create({
                      data: { jobId, role: 'assistant', content: responseText },
                    });
                  }

                  const ttsBuffer = await textToSpeech(responseText);
                  const mulawBuffer = encodePcmToMulaw(ttsBuffer);
                  const base64Audio = mulawBuffer.toString('base64');

                  if (ws.readyState === WebSocket.OPEN) {
                    ws.send(
                      JSON.stringify({
                        event: 'media',
                        streamSid: streamSid ?? message.streamSid,
                        media: { payload: base64Audio },
                      }),
                    );
                  }
                } catch (err) {
                  console.error('Error processing audio:', err);
                } finally {
                  processingAudio = false;
                }
              }
            }
            break;

          case 'stop':
            console.log(`Stream stopped for call ${callSid}`);
            break;
        }
      } catch (err) {
        console.error('Error handling WebSocket message:', err);
      }
    });

    ws.on('error', (err) => {
      console.error('WebSocket error:', err);
    });

    ws.on('close', () => {
      console.log(`WebSocket closed for call ${callSid}`);
    });
  });
}
