import 'dotenv/config';
import path from 'path';
import { PrismaClient } from '@prisma/client';

// Provide a default SQLite database path when DATABASE_URL is not set
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = `file:${path.resolve(process.cwd(), 'dev.db')}`;
}

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

export const prisma = globalForPrisma.prisma || new PrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export default prisma;
