import { Request, Response, NextFunction } from 'express';
import twilio from 'twilio';

export function twilioValidator(req: Request, res: Response, next: NextFunction): void {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) {
    next();
    return;
  }

  const signature = req.headers['x-twilio-signature'] as string;
  const url = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
  const params = req.body as Record<string, string>;

  const isValid = twilio.validateRequest(authToken, signature, url, params);
  if (!isValid) {
    res.status(403).json({ error: 'Invalid Twilio signature' });
    return;
  }
  next();
}
