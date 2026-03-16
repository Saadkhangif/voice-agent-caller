#!/usr/bin/env node
/**
 * scripts/db-setup.js
 *
 * Thin wrapper around `prisma` CLI commands that ensures DATABASE_URL has a
 * sensible default (file:./dev.db) before Prisma tries to read it.
 *
 * Usage (via npm scripts):
 *   node scripts/db-setup.js db push
 *   node scripts/db-setup.js generate
 *   node scripts/db-setup.js migrate dev
 */
'use strict';

require('dotenv').config();

if (!process.env.DATABASE_URL) {
  const path = require('path');
  process.env.DATABASE_URL = 'file:' + path.join(process.cwd(), 'dev.db');
}

const { execSync } = require('child_process');
const args = process.argv.slice(2);

if (args.length === 0) {
  args.push('db', 'push');
}

const cmd = ['npx', 'prisma'].concat(args).join(' ');

execSync(cmd, { stdio: 'inherit', env: process.env });
