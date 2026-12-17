import { NextRequest, NextResponse } from 'next/server';
import { signPurposeToken, verifyPurposeToken } from '@/lib/crypto';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { getTargetFlag } from '@/lib/target-flags';

/**
 * Server side of the "Broken Auth" CTF target (app/ctf-targets/broken-auth).
 * It emulates a SQL-injectable login and notes search. The emulation (and the flag)
 * lives here so the flag is not shipped in the page's JavaScript.
 */

const PURPOSE = 'ctf-broken-auth-admin';

const NOTES = [
  { id: 1, title: 'Reminder: rotate the guest wifi password' },
  { id: 2, title: "Room booking for Thursday's workshop confirmed" },
  { id: 3, title: 'Printer on 2nd floor is out of toner again' },
  { id: 4, title: 'Follow up with sponsors about swag order' },
];

function login(username: string, password: string) {
  const u = username.trim();
  const p = password.trim();
  const lower = u.toLowerCase();

  // Emulated query:
  // SELECT id, username, is_admin FROM users WHERE username = '${username}' AND password = '${password}'
  const isSqliBypass =
    u.includes("'") &&
    (u.includes('--') || u.includes('#') || lower.includes("or '1'='1") || lower.includes('or 1=1')) &&
    lower.includes('admin');

  if (isSqliBypass) {
    return { admin: true, token: signPurposeToken(PURPOSE, { u: 'admin' }, 2 * 60 * 60) };
  }

  if (u === 'guest' && p === 'guest123') {
    return { admin: false, message: 'Welcome, guest. You are logged in, but you are not an admin.', success: true };
  }

  if (u.includes("'") && !u.includes('--') && !u.includes('#')) {
    return {
      admin: false,
      success: false,
      message: `Database error: near "'": syntax error in SQL query: SELECT id, username, is_admin FROM users WHERE username = '${username}' AND password = '${password}'`,
    };
  }

  return { admin: false, success: false, message: 'Invalid username or password.' };
}

function search(query: string) {
  const q = query.trim();
  if (!q) return { results: null };

  // Emulated query: SELECT id, title FROM notes WHERE title LIKE '%${q}%'
  const lower = q.toLowerCase();
  if (lower.includes('union') && lower.includes('select')) {
    if (lower.includes('secrets')) {
      return { results: [{ id: 99, title: getTargetFlag('broken-auth') }] };
    }
    return {
      results: [],
      error: 'Database error: no such table in UNION query. Hint: the security review noted that administrative flags were isolated in the `secrets` table.',
    };
  }

  if (q.includes("'") && !q.includes('--') && !q.includes('#')) {
    return {
      results: [],
      error: `Database error: unrecognized token in query: SELECT id, title FROM notes WHERE title LIKE '%${q}%'`,
    };
  }

  return { results: NOTES.filter((n) => n.title.toLowerCase().includes(lower)) };
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`ctf-broken-auth:${getClientIp(req.headers)}`, 60, 60000);
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Too many requests. Slow down a little.' }, { status: 429 });
  }

  try {
    const body = await req.json();
    const action = body?.action;

    if (action === 'login') {
      return NextResponse.json(login(String(body.username ?? ''), String(body.password ?? '')));
    }

    if (action === 'search') {
      if (!verifyPurposeToken(PURPOSE, String(body.token ?? ''))) {
        return NextResponse.json({ error: 'Session expired. Please sign in again.', expired: true }, { status: 401 });
      }
      return NextResponse.json(search(String(body.query ?? '')));
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  }
}
