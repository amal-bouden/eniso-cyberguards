import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSameOrigin, getSessionUser } from '@/lib/auth';
import { hashFlag } from '@/lib/crypto';
import { checkRateLimit } from '@/lib/rate-limit';
import { calculateScore, formatSolveDuration } from '@/lib/scoring';
import { SQUAD_COMPETITION, getSquadEventStatus } from '@/lib/competition';
import { ensureDatabaseInitialized } from '@/lib/db-auto-init';

export async function POST(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin header' }, { status: 403 });
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Authentication required to submit flags.' }, { status: 401 });
  }

  // Rate Limiting: 12 attempts per minute per member
  const rlKey = `submit-flag:${user.userId}`;
  const rl = checkRateLimit(rlKey, 12, 60000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        status: 'rate_limited',
        message: `Rate limit exceeded! Max 12 submissions per minute. Retry in ${Math.ceil(rl.resetMs / 1000)}s.`,
      },
      { status: 429 }
    );
  }

  try {
    await ensureDatabaseInitialized();
    const body = await req.json();
    const { challengeId, flag } = body;

    if (!challengeId || !flag) {
      return NextResponse.json({ error: 'Challenge ID and Flag are required.' }, { status: 400 });
    }

    const challenge = await prisma.challenge.findUnique({
      where: { id: challengeId },
      include: {
        solves: {
          include: {
            user: {
              select: { role: true },
            },
          },
        },
      },
    });

    if (!challenge) {
      return NextResponse.json({ error: 'Challenge not found.' }, { status: 404 });
    }

    // Draft mode check: Non-admins cannot submit flags to draft challenges
    if (challenge.isDraft && user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Challenge is in draft mode.' }, { status: 403 });
    }

    // Attempt limit (e.g. the Event Day finale allows 3 tries). Counted per member,
    // only for members who have not solved it yet. Admin tests are never limited.
    const maxAttempts = challenge.maxAttempts || 0;
    const limited = maxAttempts > 0 && user.role !== 'ADMIN' && !challenge.solves.some((s) => s.userId === user.userId);
    let attemptsUsed = 0;
    if (limited) {
      attemptsUsed = await prisma.flagAttempt.count({ where: { userId: user.userId, challengeId: challenge.id } });
      if (attemptsUsed >= maxAttempts) {
        return NextResponse.json(
          {
            status: 'no_attempts_left',
            message: `LOCKED: You have used all ${maxAttempts} attempts for this challenge.`,
            attemptsLeft: 0,
          },
          { status: 403 }
        );
      }
    }

    // Hash check (supports comma-separated valid hashes for alt_flags)
    const submittedHash = hashFlag(flag, challenge.flagSalt);
    const validHashes = challenge.flagHash.split(',').map((h) => h.trim());
    const isCorrect = validHashes.includes(submittedHash);

    if (!isCorrect) {
      if (limited) {
        await prisma.flagAttempt.create({ data: { userId: user.userId, challengeId: challenge.id } });
        const attemptsLeft = Math.max(0, maxAttempts - attemptsUsed - 1);
        return NextResponse.json({
          status: 'incorrect',
          message: `ACCESS DENIED: Flag submission invalid. ${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} left.`,
          attemptsLeft,
        });
      }
      return NextResponse.json({
        status: 'incorrect',
        message: 'ACCESS DENIED: Flag submission invalid.',
      });
    }

    // Solve duration comes from the server-side start record (see /api/challenges/start).
    // A time sent by the browser is never trusted. No start record means no speed bonus.
    const startRecord = await prisma.challengeStart.findUnique({
      where: { userId_challengeId: { userId: user.userId, challengeId: challenge.id } },
      select: { startedAt: true },
    });
    const durationSeconds = startRecord
      ? Math.max(0, Math.floor((Date.now() - startRecord.startedAt.getTime()) / 1000))
      : 3600;

    // Admin test submission check
    if (user.role === 'ADMIN') {
      const adminScore = calculateScore(challenge.points, durationSeconds, false);
      return NextResponse.json({
        status: 'admin_test',
        message: 'FLAG VERIFIED (ADMIN TEST): Test submission successful. 0 points awarded.',
        points: 0,
        scoring: adminScore,
        isFirstBlood: false,
      });
    }

    // Check user's team affiliation
    const dbUser = await prisma.user.findUnique({
      where: { id: user.userId },
      select: { id: true, teamId: true },
    });

    // Squad event rules: while it is live you need a squad and one solve counts for
    // the whole squad. After it ends the challenges are solo practice for everyone.
    const isSquadChallenge = challenge.competition === SQUAD_COMPETITION;
    const squadEventLive = isSquadChallenge ? !(await getSquadEventStatus()).ended : false;

    if (squadEventLive && !dbUser?.teamId) {
      return NextResponse.json(
        {
          status: 'team_required',
          message: 'SQUAD REQUIRED: Operation Gh0st Medal is a team event. Create or join a squad to submit. Solo play opens when the event ends.',
        },
        { status: 403 }
      );
    }

    if (squadEventLive && dbUser?.teamId) {
      const existingTeamSolve = await prisma.solve.findFirst({
        where: {
          challengeId: challenge.id,
          teamId: dbUser.teamId,
        },
      });
      if (existingTeamSolve) {
        return NextResponse.json({
          status: 'already_solved',
          message: 'TEAM SOLVE: An operative on your team has already captured this flag!',
        });
      }
    }

    // Member submission: Check if already solved individually
    const existingSolve = challenge.solves.find((s) => s.userId === user.userId);
    if (existingSolve) {
      const existingPoints = existingSolve.points ?? challenge.points;
      return NextResponse.json({
        status: 'already_solved',
        message: 'ALREADY SOLVED: You have already captured this flag!',
        points: existingPoints,
        scoring: {
          basePoints: existingSolve.basePoints ?? challenge.points,
          speedBonus: existingSolve.speedBonus ?? 0,
          firstBloodBonus: existingSolve.firstBloodBonus ?? 0,
          totalPoints: existingPoints,
          timeTakenSeconds: existingSolve.timeTakenSeconds ?? 0,
          isFirstBlood: existingSolve.isFirstBlood ?? false,
          decayPercent: 0,
        },
      });
    }

    // Record the solve first without first blood. The unique (userId, challengeId)
    // index stops double solves from parallel submissions.
    const baseCalc = calculateScore(challenge.points, durationSeconds, false);
    let solve;
    try {
      solve = await prisma.solve.create({
        data: {
          userId: user.userId,
          challengeId: challenge.id,
          // After the squad event, solves are personal and no longer count for the team.
          teamId: isSquadChallenge && !squadEventLive ? null : dbUser?.teamId || null,
          points: baseCalc.totalPoints,
          basePoints: baseCalc.basePoints,
          speedBonus: baseCalc.speedBonus,
          firstBloodBonus: 0,
          timeTakenSeconds: baseCalc.timeTakenSeconds,
          isFirstBlood: false,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002' || /unique/i.test(err?.message || '')) {
        return NextResponse.json({
          status: 'already_solved',
          message: 'ALREADY SOLVED: You have already captured this flag!',
        });
      }
      throw err;
    }

    // First blood goes to the earliest member solve that is stored, so two
    // simultaneous correct submissions cannot both claim it.
    const earliest = await prisma.solve.findFirst({
      where: { challengeId: challenge.id, user: { role: 'MEMBER' } },
      orderBy: [{ solvedAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    const isFirstBlood = earliest?.id === solve.id;
    let scoreCalc = baseCalc;
    if (isFirstBlood) {
      scoreCalc = calculateScore(challenge.points, durationSeconds, true);
      await prisma.solve.update({
        where: { id: solve.id },
        data: {
          points: scoreCalc.totalPoints,
          firstBloodBonus: scoreCalc.firstBloodBonus,
          isFirstBlood: true,
        },
      });
    }

    const timeFormatted = formatSolveDuration(durationSeconds);
    const successMsg = isFirstBlood
      ? `FIRST BLOOD! 🔥 +${scoreCalc.totalPoints} PTS (Base: ${scoreCalc.basePoints}, Speed [${timeFormatted}]: +${scoreCalc.speedBonus}, First Blood: +${scoreCalc.firstBloodBonus})`
      : `FLAG ACCEPTED! 🎉 +${scoreCalc.totalPoints} PTS (Base: ${scoreCalc.basePoints}, Speed [${timeFormatted}]: +${scoreCalc.speedBonus})`;

    return NextResponse.json({
      status: 'correct',
      message: successMsg,
      points: scoreCalc.totalPoints,
      scoring: scoreCalc,
      isFirstBlood,
      challengeTitle: challenge.title,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Submission processing error' }, { status: 500 });
  }
}
