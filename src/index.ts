import 'dotenv/config';
import 'express-async-errors';
import { execSync } from 'child_process';
import express from 'express';
import http from 'http';
import prisma from './db/prisma';
import callsRouter from './routes/calls';
import twilioRouter from './routes/twilio';
import { handleStreamUpgrade } from './ws/stream';

/**
 * Ensure the SQLite database exists and the Prisma schema has been applied.
 * On first run (or after a schema change) this calls `prisma db push` once,
 * which is fast (<200 ms) and idempotent.
 */
async function ensureDatabase(): Promise<void> {
  try {
    // sqlite_master always exists; count our main table to detect a fresh DB.
    // Prisma uses PascalCase table names for SQLite (e.g. "CallJob", not "call_job").
    const rows = await prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(*) AS cnt FROM sqlite_master
      WHERE type = 'table' AND name = 'CallJob'
    `;
    if (Number(rows[0]?.cnt ?? 0) === 0) {
      console.log('🔧  Applying database schema (first run)…');
      execSync('npx prisma db push --skip-generate', {
        env: process.env,
        stdio: 'inherit',
      });
      console.log('✅  Database schema applied.');
    }
  } catch (err) {
    console.error('❌  Failed to initialize database:', err);
    process.exit(1);
  }
}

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
  ensureDatabase().then(() => {
    server.listen(PORT, () => {
      const dryRun = process.env.DRY_RUN === 'true';
      console.log(
        `🚀  Server listening on port ${PORT}  [DRY_RUN=${dryRun}]`,
      );
    });
  });
}

export { app, server };
