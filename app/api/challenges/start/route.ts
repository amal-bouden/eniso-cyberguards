import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSameOrigin, getSessionUser } from '@/lib/auth';
import { buildChallengeView } from '@/lib/challenge-view';

/**
 * Records (once) when the signed-in member started a challenge and returns that time.
 * The speed bonus in /api/submit-flag is computed from this server-side timestamp.
 */
export async function POST(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  try {
    const { challengeId } = await req.json();
    if (!challengeId || typeof challengeId !== 'string') {
      return NextResponse.json({ error: 'Challenge ID is required.' }, { status: 400 });
    }

    const challenge = await prisma.challenge.findUnique({
      where: { id: challengeId },
    });
    if (!challenge || (challenge.isDraft && user.role !== 'ADMIN')) {
      return NextResponse.json({ error: 'Challenge not found.' }, { status: 404 });
    }

    const start = await prisma.challengeStart.upsert({
      where: { userId_challengeId: { userId: user.userId, challengeId } },
      update: {},
      create: { userId: user.userId, challengeId },
    });

    // Starting unlocks the briefing, files, target and hint for this member.
    const view = buildChallengeView(challenge, {
      username: user.username,
      isAdmin: user.role === 'ADMIN',
      isSolved: false,
      startedAt: start.startedAt,
    });

    return NextResponse.json({
      startedAt: start.startedAt.toISOString(),
      serverNow: new Date().toISOString(),
      challenge: view,
    });
  } catch (e: any) {
    return NextResponse.json({ error: 'Could not start challenge.' }, { status: 500 });
  }
}
