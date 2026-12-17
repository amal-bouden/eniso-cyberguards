import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSameOrigin, getSessionUser } from '@/lib/auth';
import { generateSalt, hashFlag } from '@/lib/crypto';
import { buildChallengeView } from '@/lib/challenge-view';
import { SQUAD_COMPETITION, getSquadEventStatus, normalizeCompetition, serializeStatus } from '@/lib/competition';
import { ensureDatabaseInitialized } from '@/lib/db-auto-init';


export async function GET(req: NextRequest) {
  try {
    await ensureDatabaseInitialized();
    const user = await getSessionUser();
    const isAdmin = user?.role === 'ADMIN';

    // Filter out drafts for non-admins
    const whereCondition = isAdmin ? {} : { isDraft: false };

    const challenges = await prisma.challenge.findMany({
      where: whereCondition,
      orderBy: { points: 'asc' },
      select: {
        id: true,
        title: true,
        category: true,
        description: true,
        points: true,
        hint: true,
        instanceUrl: true,
        isPerUserInstance: true,
        isDraft: true,
        competition: true,
        hints: true,
        maxAttempts: true,
        createdAt: true,
        solves: {
          orderBy: { solvedAt: 'asc' },
          select: {
            solvedAt: true,
            teamId: true,
            user: {
              select: {
                id: true,
                username: true,
                role: true,
              },
            },
          },
        },
      },
    });

    const squadEvent = await getSquadEventStatus();

    let userTeamId: string | null = null;
    const startMap = new Map<string, Date>();
    const hintMap = new Map<string, number[]>();
    const attemptMap = new Map<string, number>();
    if (user?.userId) {
      const dbUser = await prisma.user.findUnique({
        where: { id: user.userId },
        select: { teamId: true },
      });
      userTeamId = dbUser?.teamId || null;

      const starts = await prisma.challengeStart.findMany({
        where: { userId: user.userId },
        select: { challengeId: true, startedAt: true },
      });
      for (const st of starts) startMap.set(st.challengeId, st.startedAt);

      const unlocks = await prisma.hintUnlock.findMany({
        where: { userId: user.userId },
        select: { challengeId: true, hintIndex: true },
      });
      for (const u of unlocks) {
        if (!hintMap.has(u.challengeId)) hintMap.set(u.challengeId, []);
        hintMap.get(u.challengeId)!.push(u.hintIndex);
      }

      const attempts = await prisma.flagAttempt.groupBy({
        by: ['challengeId'],
        where: { userId: user.userId },
        _count: { _all: true },
      });
      for (const a of attempts) attemptMap.set(a.challengeId, a._count._all);
    }

    // Solve counts, first blood, and the challenge view (locked until the member presses Start)
    const formattedChallenges = challenges.map((ch) => {
      const validSolves = ch.solves.filter((s) => s.user.role !== 'ADMIN');
      const solveCount = validSolves.length;
      const firstBlood = validSolves[0] ? validSolves[0].user.username : null;
      const isSolvedByCurrentUser = user
        ? validSolves.some(
            (s) =>
              s.user.id === user.userId ||
              // A squadmate's solve counts as yours only while the squad event is live
              (!squadEvent.ended &&
                userTeamId &&
                s.teamId &&
                s.teamId === userTeamId &&
                ch.competition === SQUAD_COMPETITION)
          )
        : false;

      return {
        ...buildChallengeView(ch, {
          username: user?.username,
          isAdmin,
          isSolved: isSolvedByCurrentUser,
          startedAt: startMap.get(ch.id) ?? null,
          unlockedHints: hintMap.get(ch.id),
          attemptsUsed: attemptMap.get(ch.id) ?? 0,
        }),
        solveCount,
        firstBlood,
        isSolved: isSolvedByCurrentUser,
      };
    });

    return NextResponse.json({ challenges: formattedChallenges, squadEvent: serializeStatus(squadEvent) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Failed to fetch challenges' }, { status: 500 });
  }
}

// ADMIN ONLY - Create new challenge
export async function POST(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }

  const user = await getSessionUser();
  if (user?.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { title, category, description, points, flag, hint, instanceUrl, isPerUserInstance, isDraft, competition } = body;

    if (!title || !category || !description || !points || !flag) {
      return NextResponse.json({ error: 'Missing required fields (title, category, description, points, flag).' }, { status: 400 });
    }

    const salt = generateSalt();
    const flagHash = hashFlag(flag, salt);

    const newChallenge = await prisma.challenge.create({
      data: {
        title: title.trim(),
        category: category.trim(),
        description: description.trim(),
        points: parseInt(points, 10),
        flagSalt: salt,
        flagHash: flagHash,
        hint: hint ? hint.trim() : null,
        instanceUrl: instanceUrl ? instanceUrl.trim() : null,
        isPerUserInstance: isPerUserInstance !== undefined ? Boolean(isPerUserInstance) : true,
        isDraft: Boolean(isDraft),
        competition: normalizeCompetition(competition),
      },
    });

    return NextResponse.json({ success: true, challenge: newChallenge });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Failed to create challenge' }, { status: 500 });
  }
}

// ADMIN ONLY - Update challenge
export async function PATCH(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }

  const user = await getSessionUser();
  if (user?.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { id, title, category, description, points, flag, hint, instanceUrl, isPerUserInstance, isDraft, competition } = body;

    if (!id) {
      return NextResponse.json({ error: 'Challenge ID is required.' }, { status: 400 });
    }

    const updateData: any = {};
    if (title !== undefined) updateData.title = title.trim();
    if (category !== undefined) updateData.category = category.trim();
    if (description !== undefined) updateData.description = description.trim();
    if (points !== undefined) updateData.points = parseInt(points, 10);
    if (hint !== undefined) updateData.hint = hint ? hint.trim() : null;
    if (instanceUrl !== undefined) updateData.instanceUrl = instanceUrl ? instanceUrl.trim() : null;
    if (isPerUserInstance !== undefined) updateData.isPerUserInstance = Boolean(isPerUserInstance);
    if (isDraft !== undefined) updateData.isDraft = Boolean(isDraft);
    if (competition !== undefined) updateData.competition = normalizeCompetition(competition);

    if (flag && flag.trim().length > 0) {
      const salt = generateSalt();
      updateData.flagSalt = salt;
      updateData.flagHash = hashFlag(flag, salt);
    }

    const updated = await prisma.challenge.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json({ success: true, challenge: updated });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Failed to update challenge' }, { status: 500 });
  }
}

// ADMIN ONLY - Delete challenge
export async function DELETE(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }

  const user = await getSessionUser();
  if (user?.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'Challenge ID is required' }, { status: 400 });
    }

    await prisma.challenge.delete({
      where: { id },
    });

    return NextResponse.json({ success: true, message: 'Challenge deleted successfully' });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Failed to delete challenge' }, { status: 500 });
  }
}
