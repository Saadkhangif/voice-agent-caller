import { Router, Request, Response } from 'express';
import { twilioValidator } from '../middleware/twilioValidator';
import { generateTwiML, handleAmd } from '../services/twilioService';
import prisma from '../db/prisma';

const router = Router();

router.use(twilioValidator);

router.post('/voice', (req: Request, res: Response) => {
  res.set('Content-Type', 'text/xml');

  const answeredBy = (req.body as Record<string, string>).AnsweredBy;
  if (process.env.ENABLE_AMD === 'true' && answeredBy) {
    res.send(handleAmd(answeredBy, req));
    return;
  }

  res.send(generateTwiML(req));
});

router.post('/status', async (req: Request, res: Response) => {
  const body = req.body as Record<string, string>;
  const { CallSid, CallStatus } = body;

  if (!CallSid) {
    res.status(400).json({ error: 'Missing CallSid' });
    return;
  }

  const job = await prisma.callJob.findFirst({
    where: { twilioCallSid: CallSid },
  });

  if (job) {
    await prisma.callEvent.create({
      data: {
        jobId: job.id,
        eventType: 'status',
        payload: JSON.stringify(body),
      },
    });

    const terminalStatuses = ['completed', 'failed', 'busy', 'no-answer', 'canceled'];
    if (CallStatus && terminalStatuses.includes(CallStatus)) {
      const mappedStatus = CallStatus === 'completed' ? 'completed' : 'failed';
      await prisma.callJob.update({
        where: { id: job.id },
        data: { status: mappedStatus },
      });
    }
  }

  res.status(200).send('OK');
});

export default router;
