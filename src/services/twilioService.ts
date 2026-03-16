import twilio from 'twilio';
import { twiml } from 'twilio';
import { Request } from 'express';
import prisma from '../db/prisma';
import type { CallJob } from '@prisma/client';

export async function makeCall(job: CallJob): Promise<void> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID!;
  const authToken = process.env.TWILIO_AUTH_TOKEN!;
  const fromNumber = process.env.TWILIO_FROM_NUMBER!;
  const baseUrl = process.env.BASE_URL!;

  const client = twilio(accountSid, authToken);

  const callParams: Parameters<typeof client.calls.create>[0] = {
    to: job.phone,
    from: fromNumber,
    url: `${baseUrl}/twilio/voice`,
    statusCallback: `${baseUrl}/twilio/status`,
    statusCallbackMethod: 'POST',
  };

  if (process.env.ENABLE_AMD === 'true') {
    // machineDetection is a valid Twilio param but missing from older type definitions
    (callParams as unknown as Record<string, unknown>).machineDetection = 'DetectMessageEnd';
  }

  const call = await client.calls.create(callParams);

  await prisma.callJob.update({
    where: { id: job.id },
    data: { twilioCallSid: call.sid },
  });
}

export function generateTwiML(req: Request): string {
  const response = new twiml.VoiceResponse();
  const connect = response.connect();
  connect.stream({ url: `wss://${req.get('host')}/twilio/stream` });
  return response.toString();
}

export function handleAmd(answeredBy: string, req: Request): string {
  const response = new twiml.VoiceResponse();

  if (answeredBy === 'machine_start' || answeredBy.startsWith('machine_end')) {
    const voicemailText =
      process.env.VOICEMAIL_DROP_TEXT ||
      'Hi, I missed you. Please call me back at your convenience.';
    response.say(voicemailText);
    response.hangup();
  } else {
    const connect = response.connect();
    connect.stream({ url: `wss://${req.get('host')}/twilio/stream` });
  }

  return response.toString();
}
