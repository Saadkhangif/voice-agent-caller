import { Router, Request, Response } from 'express';
import prisma from '../db/prisma';
import { callQueue } from '../queue/callQueue';

const router = Router();

router.post('/', async (req: Request, res: Response) => {
  const { phones, metadata, idempotencyKey } = req.body as {
    phones: string[];
    metadata?: Record<string, unknown>;
    idempotencyKey?: string;
  };

  if (!phones || !Array.isArray(phones) || phones.length === 0) {
    res.status(400).json({ error: 'phones must be a non-empty array' });
    return;
  }

  if (idempotencyKey) {
    const existing = await prisma.callJob.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      res.status(200).json([existing]);
      return;
    }
  }

  const jobs = await Promise.all(
    phones.map((phone, index) =>
      prisma.callJob.create({
        data: {
          phone,
          metadata: metadata ? JSON.stringify(metadata) : undefined,
          // idempotencyKey applies only to the first phone; subsequent phones in a batch
          // are always created fresh even on retry (unique constraint is per-job).
          idempotencyKey: index === 0 ? (idempotencyKey ?? null) : null,
          status: 'queued',
        },
      }),
    ),
  );

  jobs.forEach((job) => callQueue.enqueue(job.id));

  res.status(201).json(jobs);
});

router.get('/', async (_req: Request, res: Response) => {
  const jobs = await prisma.callJob.findMany({
    orderBy: { createdAt: 'desc' },
  });
  res.json(jobs);
});

router.get('/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const job = await prisma.callJob.findUnique({
    where: { id },
    include: {
      events: true,
      transcriptLines: true,
      messages: true,
      attempts: true,
    },
  });
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  res.json(job);
});

export default router;
