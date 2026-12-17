import crypto from 'crypto';

// Dev-only fallback so `npm run dev` works without a .env. Never used in production.
const DEV_FALLBACK_SECRET = 'dev-only-insecure-cyberguards-secret-do-not-use-in-prod';

/**
 * Returns the HMAC secret for session tokens. In production a strong JWT_SECRET
 * (at least 32 characters) is required; the app refuses to sign or verify
 * sessions without one instead of silently using a public default.
 */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set to a random string of at least 32 characters.');
  }
  return secret || DEV_FALLBACK_SECRET;
}

/**
 * Sign / verify small HMAC tokens for other purposes (e.g. CTF target sessions).
 * The purpose string keeps these tokens from being usable as platform sessions.
 */
export function signPurposeToken(purpose: string, data: Record<string, unknown>, ttlSeconds = 3600): string {
  const body = Buffer.from(JSON.stringify({ ...data, p: purpose, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString('base64url');
  const sig = crypto.createHmac('sha256', getJwtSecret()).update(`${purpose}.${body}`).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyPurposeToken(purpose: string, token: string): Record<string, unknown> | null {
  try {
    const [body, sig] = String(token).split('.');
    if (!body || !sig) return null;
    const expected = crypto.createHmac('sha256', getJwtSecret()).update(`${purpose}.${body}`).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
    if (data.p !== purpose || typeof data.exp !== 'number' || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Constant-time string comparison (for setup codes and similar secrets).
 */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Generate salt for flag or password hashing
 */
export function generateSalt(length = 16): string {
  return crypto.randomBytes(length).toString('hex');
}

/**
 * Hash flag using SHA-256 with salt
 * Hash = SHA256(flag.trim() + salt)
 */
export function hashFlag(flag: string, salt: string): string {
  const normalized = flag.trim();
  return crypto.createHash('sha256').update(normalized + salt).digest('hex');
}

/**
 * Hash password with scrypt
 */
export function hashPassword(password: string): string {
  const salt = generateSalt(16);
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

/**
 * Verify password against stored scrypt hash
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const [salt, hash] = storedHash.split(':');
    if (!salt || !hash) return false;
    const testHash = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(testHash, 'hex'));
  } catch {
    return false;
  }
}

export interface SessionPayload {
  userId: string;
  username: string;
  email: string;
  role: 'MEMBER' | 'ADMIN';
  exp: number;
}

/**
 * Create a signed session token
 */
export function signSession(payload: Omit<SessionPayload, 'exp'>, expiresInDays = 14): string {
  const exp = Math.floor(Date.now() / 1000) + expiresInDays * 24 * 60 * 60;
  const fullPayload: SessionPayload = { ...payload, exp };
  
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${header}.${body}`)
    .digest('base64url');

  return `${header}.${body}.${signature}`;
}

/**
 * Verify and decode session token
 */
export function verifySession(token: string): SessionPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [header, body, signature] = parts;
    const expectedSig = crypto
      .createHmac('sha256', getJwtSecret())
      .update(`${header}.${body}`)
      .digest('base64url');

    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) {
      return null;
    }

    const payload: SessionPayload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
    if (payload.exp < Math.floor(Date.now() / 1000)) {
      return null; // Expired
    }

    return payload;
  } catch {
    return null;
  }
}
