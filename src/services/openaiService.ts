import OpenAI from 'openai';
import { toFile } from 'openai';

let openaiClient: OpenAI | null = null;

function getClient(): OpenAI {
  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return openaiClient;
}

export async function transcribeAudio(audioBuffer: Buffer): Promise<string> {
  if (process.env.DRY_RUN === 'true') {
    return 'Hello, this is a simulated transcription.';
  }
  const client = getClient();
  const file = await toFile(audioBuffer, 'audio.wav', { type: 'audio/wav' });
  const response = await client.audio.transcriptions.create({
    model: 'whisper-1',
    file,
  });
  return response.text;
}

export async function chat(
  messages: { role: 'user' | 'assistant' | 'system'; content: string }[],
): Promise<string> {
  if (process.env.DRY_RUN === 'true') {
    return 'Hello, this is a simulated agent response.';
  }
  const client = getClient();
  const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    messages,
  });
  return response.choices[0]?.message?.content ?? '';
}

export async function textToSpeech(text: string): Promise<Buffer> {
  if (process.env.DRY_RUN === 'true') {
    return Buffer.from('simulated-audio-data');
  }
  const client = getClient();
  const response = await client.audio.speech.create({
    model: 'tts-1',
    voice: 'alloy',
    input: text,
  });
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
