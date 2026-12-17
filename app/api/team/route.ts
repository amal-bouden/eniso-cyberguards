import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser, checkSameOrigin } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import crypto from 'crypto';
import { getSquadEventStatus, serializeStatus } from '@/lib/competition';

export const dynamic = 'force-dynamic';

function generateTeamCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars.charAt(crypto.randomInt(chars.length));
  }
  return `GHOST-${code}`;
}

export async function GET() {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      include: {
        team: {
          include: {
            members: {
              select: {
                id: true,
                username: true,
                role: true,
                isCaptain: true,
                createdAt: true,
              },
            },
            solves: {
              include: {
                challenge: {
                  select: {
                    id: true,
                    title: true,
                    points: true,
                    category: true,
                    competition: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    const squadEvent = serializeStatus(await getSquadEventStatus());

    if (!user || !user.team) {
      return NextResponse.json({ team: null, squadEvent });
    }

    const team = user.team;
    const isCaptain = team.captainId === user.id;

    // Filter solves for gh0st-medal
    const gh0stSolves = team.solves.filter(
      (s) =>
        s.challenge?.competition === 'gh0st-medal' &&
        (!squadEvent.ended || !squadEvent.endsAt || s.solvedAt <= new Date(squadEvent.endsAt))
    );
    const totalPoints = gh0stSolves.reduce((sum, s) => sum + (s.points ?? s.challenge.points), 0);

    return NextResponse.json({
      squadEvent,
      team: {
        id: team.id,
        name: team.name,
        code: team.code,
        captainId: team.captainId,
        isCaptain,
        totalPoints,
        solveCount: gh0stSolves.length,
        members: team.members,
        solves: gh0stSolves.map((s) => ({
          challengeId: s.challenge.id,
          challengeTitle: s.challenge.title,
          points: s.points ?? s.challenge.points,
          solvedAt: s.solvedAt,
        })),
      },
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Failed to fetch team' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin header' }, { status: 403 });
  }

  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json();
    const { action } = body;

    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      include: { team: true },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // 1. CREATE TEAM
    if (action === 'create') {
      const { name } = body;
      const cleanName = (name || '').trim();

      if (!cleanName || cleanName.length < 3 || cleanName.length > 30) {
        return NextResponse.json({ error: 'Team name must be between 3 and 30 characters.' }, { status: 400 });
      }

      if (user.teamId) {
        return NextResponse.json({ error: 'You are already in a team. Leave your current team first.' }, { status: 400 });
      }

      const existingTeam = await prisma.team.findUnique({
        where: { name: cleanName },
      });

      if (existingTeam) {
        return NextResponse.json({ error: 'Team name is already taken. Please choose another.' }, { status: 400 });
      }

      let code = generateTeamCode();
      // Ensure unique code
      while (await prisma.team.findUnique({ where: { code } })) {
        code = generateTeamCode();
      }

      const team = await prisma.team.create({
        data: {
          name: cleanName,
          code,
          captainId: user.id,
        },
      });

      await prisma.user.update({
        where: { id: user.id },
        data: {
          teamId: team.id,
          isCaptain: true,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Team "${team.name}" created successfully!`,
        team: {
          id: team.id,
          name: team.name,
          code: team.code,
          isCaptain: true,
        },
      });
    }

    // 2. JOIN TEAM
    if (action === 'join') {
      const { code } = body;
      const cleanCode = (code || '').trim().toUpperCase();

      if (!cleanCode) {
        return NextResponse.json({ error: 'Team Passcode is required.' }, { status: 400 });
      }

      // Slow down passcode guessing
      const rl = checkRateLimit(`team-join:${user.id}`, 10, 60000);
      if (!rl.allowed) {
        return NextResponse.json({ error: `Too many attempts. Retry in ${Math.ceil(rl.resetMs / 1000)}s.` }, { status: 429 });
      }

      if (user.teamId) {
        return NextResponse.json({ error: 'You are already in a team. Leave your current team first.' }, { status: 400 });
      }

      const team = await prisma.team.findUnique({
        where: { code: cleanCode },
        include: { members: true },
      });

      if (!team) {
        return NextResponse.json({ error: 'Invalid Team Passcode. Check with your team captain.' }, { status: 404 });
      }

      if (team.members.length >= 5) {
        return NextResponse.json({ error: 'This team is already full (maximum 5 operatives per team).' }, { status: 400 });
      }

      await prisma.user.update({
        where: { id: user.id },
        data: {
          teamId: team.id,
          isCaptain: false,
        },
      });

      return NextResponse.json({
        success: true,
        message: `Successfully joined "${team.name}"!`,
        team: {
          id: team.id,
          name: team.name,
          code: team.code,
          isCaptain: false,
        },
      });
    }

    // 3. LEAVE TEAM
    if (action === 'leave') {
      if (!user.teamId) {
        return NextResponse.json({ error: 'You are not in a team.' }, { status: 400 });
      }

      const team = await prisma.team.findUnique({
        where: { id: user.teamId },
        include: { members: true },
      });

      if (!team) {
        await prisma.user.update({ where: { id: user.id }, data: { teamId: null, isCaptain: false } });
        return NextResponse.json({ success: true });
      }

      const otherMembers = team.members.filter((m) => m.id !== user.id);

      if (otherMembers.length === 0) {
        // Disband team
        await prisma.user.update({ where: { id: user.id }, data: { teamId: null, isCaptain: false } });
        await prisma.team.delete({ where: { id: team.id } });
      } else if (team.captainId === user.id) {
        // Transfer captaincy to next member
        const nextCaptain = otherMembers[0];
        await prisma.team.update({
          where: { id: team.id },
          data: { captainId: nextCaptain.id },
        });
        await prisma.user.update({ where: { id: nextCaptain.id }, data: { isCaptain: true } });
        await prisma.user.update({ where: { id: user.id }, data: { teamId: null, isCaptain: false } });
      } else {
        await prisma.user.update({ where: { id: user.id }, data: { teamId: null, isCaptain: false } });
      }

      return NextResponse.json({ success: true, message: 'You have left the team.' });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Team operation failed' }, { status: 500 });
  }
}
