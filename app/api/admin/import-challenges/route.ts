import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSameOrigin, getSessionUser } from '@/lib/auth';
import { generateSalt, hashFlag } from '@/lib/crypto';
import { COMPETITIONS } from '@/lib/competition';
import { serializeHints } from '@/lib/hints';
import { ensureDatabaseInitialized } from '@/lib/db-auto-init';

export const runtime = 'nodejs';

interface ChallengeInput {
  title: string;
  category: string;
  description: string;
  points: number;
  flag: string;
  hint?: string | null;
  instanceUrl?: string | null;
  isPerUserInstance?: boolean;
  isDraft?: boolean;
  competition?: string;
  // Extra accepted spellings of the flag (stored as additional hashes with the same salt)
  altFlags?: string[];
  // Paid hints: [{ text, cost }]. The text is only shown after a member pays the cost.
  hints?: { text: string; cost: number }[];
  // Wrong submissions allowed per member (0 or missing = unlimited)
  maxAttempts?: number;
}

const isCompetition = (c?: string) => !!c && (COMPETITIONS as readonly string[]).includes(c);
const attemptsOf = (c: ChallengeInput) => Math.max(0, Math.floor(Number(c.maxAttempts) || 0));

function hashAll(c: ChallengeInput, salt: string): string {
  const flags = [c.flag, ...(Array.isArray(c.altFlags) ? c.altFlags : [])]
    .map((f) => String(f).trim())
    .filter(Boolean);
  return [...new Set(flags)].map((f) => hashFlag(f, salt)).join(',');
}

export async function POST(req: NextRequest) {
  if (!checkSameOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin header' }, { status: 403 });
  }

  const user = await getSessionUser();
  if (user?.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized. Executive Board access required.' }, { status: 403 });
  }

  try {
    await ensureDatabaseInitialized();
    const body = await req.json();
    const { challenges } = body as { challenges: ChallengeInput[] };

    if (!Array.isArray(challenges) || challenges.length === 0) {
      return NextResponse.json({ error: 'No challenges provided.' }, { status: 400 });
    }

    // Validate required fields
    for (const c of challenges) {
      if (!c.title || !c.category || !c.description || !c.flag || typeof c.points !== 'number') {
        return NextResponse.json(
          { error: `Challenge "${c.title ?? '(unnamed)'}" is missing required fields (title, category, description, flag, points).` },
          { status: 400 }
        );
      }
    }

    let created = 0;
    let updated = 0;
    const results: { title: string; action: 'created' | 'updated' }[] = [];

    for (const c of challenges) {
      const existing = await prisma.challenge.findFirst({ where: { title: c.title } });

      if (existing) {
        // Update metadata but keep the existing flag hash unless a new flag is provided
        const updateData: Record<string, unknown> = {
          category: c.category,
          description: c.description,
          points: c.points,
          hint: c.hint ?? null,
          instanceUrl: c.instanceUrl ?? null,
          isPerUserInstance: c.isPerUserInstance ?? true,
          isDraft: c.isDraft ?? false,
        };
        if (isCompetition(c.competition)) updateData.competition = c.competition;
        updateData.hints = serializeHints(c.hints);
        updateData.maxAttempts = attemptsOf(c);

        if (c.flag && c.flag.trim().length > 0) {
          const salt = generateSalt();
          updateData.flagSalt = salt;
          updateData.flagHash = hashAll(c, salt);
        }

        await prisma.challenge.update({ where: { id: existing.id }, data: updateData });
        updated++;
        results.push({ title: c.title, action: 'updated' });
      } else {
        const salt = generateSalt();
        const flagHash = hashAll(c, salt);
        await prisma.challenge.create({
          data: {
            title: c.title,
            category: c.category,
            description: c.description,
            points: c.points,
            flagSalt: salt,
            flagHash,
            hint: c.hint ?? null,
            instanceUrl: c.instanceUrl ?? null,
            isPerUserInstance: c.isPerUserInstance ?? true,
            isDraft: c.isDraft ?? false,
            competition: isCompetition(c.competition) ? (c.competition as string) : 'workshop',
            hints: serializeHints(c.hints),
            maxAttempts: attemptsOf(c),
          },
        });
        created++;
        results.push({ title: c.title, action: 'created' });
      }
    }

    return NextResponse.json({ success: true, created, updated, results });
  } catch (e: any) {
    console.error('[import-challenges]', e);
    return NextResponse.json({ error: e.message || 'Import failed' }, { status: 500 });
  }
}
