import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { getTargetFlagB64 } from '@/lib/target-flags';

/**
 * "Cookie Monster" (public/workshop/18-web-cookie-forge) — an intentionally
 * vulnerable server that trusts an unsigned base64-JSON session cookie.
 * Send { cookie } (the base64 value); role "admin" gets the admin dashboard.
 */

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`ctf-cookie-monster:${getClientIp(req.headers)}`, 60, 60000);
  if (!rl.allowed) {
    return NextResponse.json({ status: 429, body: '429 Too Many Requests' }, { status: 429 });
  }

  let raw = '';
  try {
    const body = await req.json();
    raw = String(body?.cookie ?? '').trim();
  } catch {
    return NextResponse.json({ status: 400, body: '400 Bad Request' }, { status: 400 });
  }

  let session: Record<string, unknown>;
  try {
    const normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
    session = JSON.parse(Buffer.from(normalized, 'base64').toString('utf-8'));
    if (!session || typeof session !== 'object') throw new Error('session is not an object');
  } catch (e) {
    const reason = e instanceof Error ? e.message : 'invalid';
    return NextResponse.json({ status: 500, body: `500 Internal Server Error\nFailed to parse session cookie: ${reason}` });
  }

  const username = String(session.username ?? 'user').slice(0, 64);

  if (session.role === 'admin') {
    const flagB64 = getTargetFlagB64('cookie-monster');
    if (!flagB64) {
      return NextResponse.json({ status: 503, body: '503 Target not configured (FLAG_COOKIE_MONSTER missing)' });
    }
    return NextResponse.json({
      status: 200,
      admin: true,
      body: `200 OK — Welcome to the Admin Dashboard, ${username}!

[ADMIN PANEL]
Server status: OK
Active sessions: 42
Pending alerts: 3

Confidential — Admin Access Token:
${flagB64}

Decode the token above to retrieve the flag.`,
    });
  }

  return NextResponse.json({
    status: 200,
    admin: false,
    body: `200 OK — Welcome, ${username}.

[USER DASHBOARD]
Your role: ${String(session.role ?? '').slice(0, 64)}
Access level: standard

Admin dashboard is restricted to administrators only.
403 Forbidden: insufficient privileges for /admin`,
  });
}
