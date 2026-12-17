import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSameOrigin, getSessionUser } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { ensureDatabaseInitialized } from '@/lib/db-auto-init';
import { parseHints } from '@/lib/hints';

/**
 * Unlocks (buys) one paid hint for the signed-in member and returns its text.
 * The cost is recorded once in HintUnlock and subtracted from the member's score.
 * Opening the same hint again returns the text without charging twice.
 */
export async function POST(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const rl = checkRateLimit(`hint:${user.userId}`, 20, 60000);
  if (!rl.allowed) {
    return NextResponse.json({ error: 'Too many requests. Wait a moment.' }, { status: 429 });
  }

  try {
    await ensureDatabaseInitialized();
    const { challengeId, hintIndex } = await req.json();
    const index = Number(hintIndex);
    if (!challengeId || typeof challengeId !== 'string' || !Number.isInteger(index) || index < 0) {
      return NextResponse.json({ error: 'Challenge ID and hint number are required.' }, { status: 400 });
    }

    const challenge = await prisma.challenge.findUnique({
      where: { id: challengeId },
      select: { id: true, isDraft: true, hints: true },
    });
    const isAdmin = user.role === 'ADMIN';
    if (!challenge || (challenge.isDraft && !isAdmin)) {
      return NextResponse.json({ error: 'Challenge not found.' }, { status: 404 });
    }

    const hint = parseHints(challenge.hints)[index];
    if (!hint) {
      return NextResponse.json({ error: 'Hint not found.' }, { status: 404 });
    }

    // Admins can read every hint without paying.
    if (isAdmin) {
      return NextResponse.json({ index, cost: 0, text: hint.text, charged: false });
    }

    // Hints are only for a challenge the member has started.
    const started = await prisma.challengeStart.findUnique({
      where: { userId_challengeId: { userId: user.userId, challengeId } },
      select: { id: true },
    });
    if (!started) {
      return NextResponse.json({ error: 'Start the challenge before unlocking a hint.' }, { status: 403 });
    }

    let charged = false;
    try {
      await prisma.hintUnlock.create({
        data: { userId: user.userId, challengeId, hintIndex: index, cost: hint.cost },
      });
      charged = true;
    } catch (err: unknown) {
      // Already unlocked: return the text again without charging.
      const e = err as { code?: string; message?: string };
      if (!(e?.code === 'P2002' || /unique/i.test(e?.message || ''))) throw err;
    }

    return NextResponse.json({ index, cost: hint.cost, text: hint.text, charged });
  } catch {
    return NextResponse.json({ error: 'Could not unlock the hint.' }, { status: 500 });
  }
}
