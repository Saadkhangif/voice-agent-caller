// Set env before any imports
process.env.DRY_RUN = 'true';
process.env.CALL_CONCURRENCY = '1';
process.env.DATABASE_URL = 'file:./test.db';

const mockFindUnique = jest.fn();
const mockUpdate = jest.fn().mockResolvedValue({});
const mockCreateEvent = jest.fn().mockResolvedValue({});
const mockMakeCall = jest.fn().mockResolvedValue(undefined);

jest.mock('../db/prisma', () => ({
  __esModule: true,
  default: {
    callJob: {
      findUnique: mockFindUnique,
      update: mockUpdate,
    },
    callEvent: {
      create: mockCreateEvent,
    },
  },
}));

jest.mock('../services/twilioService', () => ({
  makeCall: mockMakeCall,
}));

import { callQueue } from '../queue/callQueue';

describe('CallQueue', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.DRY_RUN = 'true';
  });

  it('processes a job in DRY_RUN mode and marks completed', async () => {
    mockFindUnique.mockResolvedValue({
      id: 'job1',
      phone: '+1234567890',
      status: 'queued',
    });

    callQueue.enqueue('job1');
    await new Promise((resolve) => setTimeout(resolve, 3000));

    const updateCalls = mockUpdate.mock.calls as Array<[{ where: { id: string }; data: { status: string } }]>;
    const statuses = updateCalls.map((c) => c[0].data.status);
    expect(statuses).toContain('processing');
    expect(statuses).toContain('completed');
  }, 10000);

  it('handles job not found without throwing', async () => {
    mockFindUnique.mockResolvedValue(null);

    callQueue.enqueue('missing-job');
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('marks job as failed if makeCall throws in real mode', async () => {
    process.env.DRY_RUN = 'false';
    mockFindUnique.mockResolvedValue({
      id: 'job2',
      phone: '+1987654321',
      status: 'queued',
    });
    mockMakeCall.mockRejectedValueOnce(new Error('Twilio error'));

    callQueue.enqueue('job2');
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'job2' },
        data: { status: 'failed' },
      }),
    );
  });
});
