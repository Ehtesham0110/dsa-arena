import crypto from 'node:crypto';

export const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface VerifiedSessionToken {
  readonly userId: string;
  readonly tokenId: string;
  readonly expiresAtMs: number;
  readonly rawToken: string;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function signSessionToken(
  userId: string,
  secret: string,
  tokenId: string = crypto.randomUUID(),
  options?: { readonly ttlMs?: number; readonly nowMs?: number },
): {
  readonly token: string;
  readonly tokenHash: string;
  readonly tokenId: string;
  readonly expiresAtMs: number;
} {
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? DEFAULT_SESSION_TTL_MS;
  const expiresAtMs = nowMs + ttlMs;
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, tid: tokenId, exp: expiresAtMs }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  const token = `${payload}.${sig}`;
  return {
    token,
    tokenHash: hashSessionToken(token),
    tokenId,
    expiresAtMs,
  };
}

export function verifySessionToken(
  rawToken: string,
  secret: string,
  nowMs: number = Date.now(),
): VerifiedSessionToken | null {
  if (typeof rawToken !== 'string') {
    return null;
  }
  const parts = rawToken.trim().split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return null;
  }
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: unknown;
      tid?: unknown;
      exp?: unknown;
    };
    if (
      typeof decoded.uid !== 'string' ||
      typeof decoded.tid !== 'string' ||
      typeof decoded.exp !== 'number' ||
      !Number.isFinite(decoded.exp)
    ) {
      return null;
    }
    if (!decoded.uid || !decoded.tid || decoded.exp <= nowMs) {
      return null;
    }
    return {
      userId: decoded.uid,
      tokenId: decoded.tid,
      expiresAtMs: decoded.exp,
      rawToken: rawToken.trim(),
    };
  } catch {
    return null;
  }
}
