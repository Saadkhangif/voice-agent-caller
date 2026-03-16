import prisma from '../db/prisma';
import { makeCall } from '../services/twilioService';

interface QueueItem {
  jobId: string;
}

class CallQueue {
  private queue: QueueItem[] = [];
  private running = 0;
  private concurrency: number;

  constructor() {
    this.concurrency = parseInt(process.env.CALL_CONCURRENCY || '1', 10);
  }

  enqueue(jobId: string): void {
    this.queue.push({ jobId });
    this.process();
  }

  private process(): void {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const item = this.queue.shift()!;
      this.running++;
      this.runJob(item.jobId).finally(() => {
        this.running--;
        this.process();
      });
    }
  }

  private async runJob(jobId: string): Promise<void> {
    const job = await prisma.callJob.findUnique({ where: { id: jobId } });
    if (!job) return;

    try {
      await prisma.callJob.update({
        where: { id: jobId },
        data: { status: 'processing' },
      });

      if (process.env.DRY_RUN === 'true') {
        await new Promise<void>((resolve) => setTimeout(resolve, 2000));
        await prisma.callEvent.create({
          data: {
            jobId,
            eventType: 'simulated',
            payload: JSON.stringify({ message: 'DRY_RUN: simulated call completed' }),
          },
        });
        await prisma.callJob.update({
          where: { id: jobId },
          data: { status: 'completed' },
        });
      } else {
        await makeCall(job);
      }
    } catch (err) {
      await prisma.callJob.update({
        where: { id: jobId },
        data: { status: 'failed' },
      });
      console.error(`Job ${jobId} failed:`, err);
    }
  }
}

export const callQueue = new CallQueue();
