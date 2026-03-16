import 'dotenv/config';
import 'express-async-errors';
import express from 'express';
import http from 'http';
import callsRouter from './routes/calls';
import twilioRouter from './routes/twilio';
import { handleStreamUpgrade } from './ws/stream';

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use('/calls', callsRouter);
app.use('/twilio', twilioRouter);

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

const PORT = parseInt(process.env.PORT || '3000', 10);
const server = http.createServer(app);

handleStreamUpgrade(server);

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

export { app, server };
