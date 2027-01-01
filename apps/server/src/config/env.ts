import crypto from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

export interface ServerConfig {
  readonly port: number;
  readonly host: string;
  readonly mongoUri: string;
  readonly corsOrigin: string;
  readonly sessionSecret: string;
  readonly nodeEnv: 'development' | 'test' | 'production';
}

const INSECURE_PLACEHOLDER_SECRET = 'replace-with-long-random-secret-in-production';

function parseNodeEnv(raw?: string): 'development' | 'test' | 'production' {
  if (raw === 'production') return 'production';
  if (raw === 'test') return 'test';
  return 'development';
}

function parsePort(raw?: string): number {
  if (!raw) return 3001;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid PORT configuration: "${raw}"`);
  }
  return parsed;
}

// Keep local guest sessions valid across dev-server restarts. This file is
// ignored by git and never used in production or when SESSION_SECRET is set.
function developmentSessionSecret(): string {
  const path = new URL('../../.session-secret.local', import.meta.url);
  try {
    writeFileSync(path, crypto.randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const secret = readFileSync(path, 'utf8').trim();
  if (secret.length < 16) throw new Error('Invalid development session secret.');
  return secret;
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const nodeEnv = parseNodeEnv(env.NODE_ENV);
  const port = parsePort(env.PORT);
  const host = (env.HOST ?? '127.0.0.1').trim() || '127.0.0.1';
  const mongoUri = (env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/dsa_arena').trim();
  const corsOrigin = (env.CORS_ORIGIN ?? 'http://localhost:5173').trim();

  const rawSecret = env.SESSION_SECRET?.trim();
  if (nodeEnv === 'production') {
    if (!rawSecret || rawSecret === INSECURE_PLACEHOLDER_SECRET || rawSecret.length < 16) {
      throw new Error(
        'SESSION_SECRET must be set to at least 16 characters in production.',
      );
    }
  }

  const sessionSecret =
    rawSecret && rawSecret !== INSECURE_PLACEHOLDER_SECRET
      ? rawSecret
      : nodeEnv === 'development'
        ? developmentSessionSecret()
        : crypto.randomBytes(32).toString('hex');

  return {
    port,
    host,
    mongoUri,
    corsOrigin,
    sessionSecret,
    nodeEnv,
  };
}
