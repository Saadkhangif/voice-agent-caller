// Set env before any imports
process.env.DRY_RUN = 'true';
process.env.BASE_URL = 'https://test.example.com';
process.env.DATABASE_URL = 'file:./test.db';

const mockFindFirst = jest.fn();
const mockCallEventCreate = jest.fn().mockResolvedValue({});
const mockCallJobUpdate = jest.fn().mockResolvedValue({});

jest.mock('../db/prisma', () => ({
  __esModule: true,
  default: {
    callJob: {
      findFirst: mockFindFirst,
      update: mockCallJobUpdate,
    },
    callEvent: {
      create: mockCallEventCreate,
    },
  },
}));

jest.mock('../queue/callQueue', () => ({
  callQueue: {
    enqueue: jest.fn(),
  },
}));

import request from 'supertest';
import express from 'express';
import 'express-async-errors';
import twilioRouter from '../routes/twilio';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/twilio', twilioRouter);
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(500).json({ error: err.message });
});

describe('POST /twilio/voice', () => {
  it('returns valid TwiML XML', async () => {
    const response = await request(app)
      .post('/twilio/voice')
      .set('Host', 'test.example.com')
      .send({});
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/text\/xml/);
    expect(response.text).toContain('<?xml');
    expect(response.text).toContain('<Response>');
    expect(response.text).toContain('<Connect>');
    expect(response.text).toContain('<Stream');
  });
});

describe('POST /twilio/status', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stores a call event for known call', async () => {
    mockFindFirst.mockResolvedValue({ id: 'job1', twilioCallSid: 'CA123' });

    const response = await request(app).post('/twilio/status').send({
      CallSid: 'CA123',
      CallStatus: 'in-progress',
    });

    expect(response.status).toBe(200);
    expect(mockCallEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          jobId: 'job1',
          eventType: 'status',
        }),
      }),
    );
  });

  it('returns 400 when CallSid is missing', async () => {
    const response = await request(app).post('/twilio/status').send({});
    expect(response.status).toBe(400);
  });

  it('handles unknown CallSid gracefully', async () => {
    mockFindFirst.mockResolvedValue(null);

    const response = await request(app).post('/twilio/status').send({
      CallSid: 'CA_UNKNOWN',
      CallStatus: 'completed',
    });

    expect(response.status).toBe(200);
  });

  it('updates job status on terminal call status', async () => {
    mockFindFirst.mockResolvedValue({ id: 'job3', twilioCallSid: 'CA456' });

    await request(app).post('/twilio/status').send({
      CallSid: 'CA456',
      CallStatus: 'completed',
    });

    expect(mockCallJobUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'job3' },
        data: { status: 'completed' },
      }),
    );
  });
});
