import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { getTargetFlag } from '@/lib/target-flags';

/**
 * Server side of "The Secure Portal" (public/workshop/11-web-jwt).
 * It deliberately reproduces the alg:none JWT bug: a token whose header says
 * alg "none" is trusted without a signature. Only then is the flag returned,
 * so the flag is never part of the static page.
 */

function decodePart(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf-8'));
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`ctf-secure-portal:${getClientIp(req.headers)}`, 30, 60000);
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Too many requests. Slow down a little.' }, { status: 429 });
  }

  try {
    const { token } = await req.json();
    const parts = String(token ?? '').trim().split('.');
    if (parts.length !== 3) {
      return NextResponse.json({ error: 'Invalid JWT format (need 3 parts separated by dots)' }, { status: 400 });
    }

    const header = decodePart(parts[0]);
    const payload = decodePart(parts[1]);

    // === INTENTIONALLY VULNERABLE (this is the challenge) ===
    if (String(header.alg).toLowerCase() === 'none' && payload.role === 'admin') {
      return NextResponse.json({ flag: getTargetFlag('secure-portal') });
    }

    if (payload.role === 'admin') {
      return NextResponse.json({ error: 'Signature verification failed.' }, { status: 403 });
    }
    return NextResponse.json({ error: `Access denied: your role is "${String(payload.role)}", admin required.` }, { status: 403 });
  } catch {
    return NextResponse.json({ error: 'Token parse error.' }, { status: 400 });
  }
}
