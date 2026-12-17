import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { getTargetFlagB64 } from '@/lib/target-flags';

/**
 * "Broken Access" (public/workshop/16-web-idor) — an intentionally vulnerable API.
 * GET /api/ctf-targets/internhub/users/{id}/profile returns any user's profile
 * without checking who is asking (IDOR). The admin's secret_note holds the flag.
 */

const STAFF: Record<number, Record<string, string | number>> = {
  2: { user_id: 2, username: 'jlambert', email: 'j.lambert@eniso-cyberguards.tn', role: 'Staff', department: 'Web Dev', joined: '2023-01-15' },
  5: { user_id: 5, username: 'mcharif', email: 'm.charif@eniso-cyberguards.tn', role: 'Staff', department: 'Network', joined: '2023-03-10' },
  13: { user_id: 13, username: 'rbouaziz', email: 'r.bouaziz@eniso-cyberguards.tn', role: 'Staff', department: 'Forensics', joined: '2023-06-22' },
  42: { user_id: 42, username: 'intern_42', email: 'intern42@eniso-cyberguards.tn', role: 'Intern', department: 'General', joined: '2024-10-01' },
};

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const rl = checkRateLimit(`ctf-internhub:${getClientIp(req.headers)}`, 60, 60000);
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Too many requests', status: 429 }, { status: 429 });
  }

  const { id } = await params;
  const uid = Number.parseInt(id, 10);

  if (uid === 1) {
    const note = getTargetFlagB64('broken-access');
    if (!note) {
      return NextResponse.json({ error: 'Target not configured (FLAG_BROKEN_ACCESS missing)', status: 503 }, { status: 503 });
    }
    return NextResponse.json({
      user_id: 1,
      username: 'admin',
      email: 'admin@eniso-cyberguards.tn',
      role: 'Administrator',
      department: 'Security Operations',
      joined: '2022-09-01',
      secret_note: note,
    });
  }

  const user = STAFF[uid];
  if (!user) {
    return NextResponse.json({ error: 'User not found', user_id: Number.isNaN(uid) ? id : uid, status: 404 }, { status: 404 });
  }
  return NextResponse.json(user);
}
