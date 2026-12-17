import { prisma } from './prisma';

/**
 * The squad (team) competition, Operation Gh0st Medal.
 *
 * While the event is live, its challenges are team play: you need a squad to submit,
 * one solve counts for the whole squad, and solves go to the Team Scoreboard.
 * Once it has ended (admin sets an end time), the challenges stay open as solo
 * practice: anyone can solve them individually, team sharing stops, and the Team
 * Scoreboard is frozen at the end time.
 */
export const SQUAD_COMPETITION = 'gh0st-medal';

/**
 * All competitions (tabs). Only gh0st-medal has squad rules; the others are solo.
 * "event-sabotage" = ECCC Event Day Sabotage (paid hints, optional attempt limits).
 */
export const COMPETITIONS = ['workshop', SQUAD_COMPETITION, 'event-sabotage'] as const;

export function normalizeCompetition(value: unknown): string {
  return typeof value === 'string' && (COMPETITIONS as readonly string[]).includes(value) ? value : 'workshop';
}
const END_KEY = 'gh0st-medal.endsAt';

export interface SquadEventStatus {
  endsAt: Date | null;
  ended: boolean;
}

export async function getSquadEventStatus(): Promise<SquadEventStatus> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: END_KEY } });
    const endsAt = row?.value ? new Date(row.value) : null;
    if (!endsAt || Number.isNaN(endsAt.getTime())) return { endsAt: null, ended: false };
    return { endsAt, ended: endsAt.getTime() <= Date.now() };
  } catch {
    // Settings table missing on an old database: treat the event as live.
    return { endsAt: null, ended: false };
  }
}

/** Set (or clear, with null) the time the squad event ends. */
export async function setSquadEventEnd(endsAt: Date | null): Promise<SquadEventStatus> {
  if (endsAt === null) {
    await prisma.setting.deleteMany({ where: { key: END_KEY } });
  } else {
    await prisma.setting.upsert({
      where: { key: END_KEY },
      update: { value: endsAt.toISOString() },
      create: { key: END_KEY, value: endsAt.toISOString() },
    });
  }
  return getSquadEventStatus();
}

export function serializeStatus(s: SquadEventStatus) {
  return { ended: s.ended, endsAt: s.endsAt ? s.endsAt.toISOString() : null };
}
