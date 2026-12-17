import { getChallengeEnhancements } from './challenge-files';
import { parseHints } from './hints';

/**
 * Shapes a challenge for the API. The briefing, files, target link and hint are
 * only included once the member has pressed Start (a ChallengeStart row exists),
 * has solved it, or is an admin. Until then only the card basics are returned,
 * so nobody can read a challenge before their speed-bonus clock is running.
 */

export interface ChallengeRow {
  id: string;
  title: string;
  category: string;
  description: string;
  points: number;
  hint: string | null;
  instanceUrl: string | null;
  isPerUserInstance: boolean;
  isDraft: boolean;
  competition: string | null;
  hints?: string | null;
  maxAttempts?: number | null;
  createdAt: Date;
}

export interface ViewerContext {
  username?: string | null;
  isAdmin: boolean;
  isSolved: boolean;
  startedAt: Date | null;
  // Paid hints this member has unlocked (indexes into the challenge's hints)
  unlockedHints?: Iterable<number>;
  // Wrong submissions this member has used (only tracked when maxAttempts > 0)
  attemptsUsed?: number;
}

/** Paid hints as shown to one member: the text only once unlocked (admins see all). */
function buildPaidHints(ch: ChallengeRow, viewer: ViewerContext, revealText: boolean) {
  const unlocked = new Set(viewer.unlockedHints ?? []);
  return parseHints(ch.hints).map((h, index) => {
    const isUnlocked = viewer.isAdmin || unlocked.has(index);
    return { index, cost: h.cost, unlocked: isUnlocked, text: revealText && isUnlocked ? h.text : null };
  });
}

export function buildChallengeView(ch: ChallengeRow, viewer: ViewerContext) {
  const enhancement = getChallengeEnhancements(ch.title);
  const unlocked = viewer.isAdmin || viewer.isSolved || viewer.startedAt !== null;

  const base = {
    id: ch.id,
    title: ch.title,
    category: enhancement?.category || ch.category,
    points: ch.points,
    isPerUserInstance: ch.isPerUserInstance,
    isDraft: ch.isDraft,
    createdAt: ch.createdAt,
    competition: ch.competition || 'workshop',
    startedAt: viewer.startedAt ? viewer.startedAt.toISOString() : null,
    maxAttempts: ch.maxAttempts || 0,
    attemptsLeft: ch.maxAttempts ? Math.max(0, ch.maxAttempts - (viewer.attemptsUsed || 0)) : null,
  };

  const files = enhancement?.files || [];
  let instanceUrl = enhancement != null ? enhancement.targetUrl : ch.instanceUrl || null;

  if (!unlocked) {
    return {
      ...base,
      locked: true,
      description: '',
      hint: null,
      instanceUrl: null,
      files: [],
      // Counts only, so the card can still show "2 FILES" / "DEDICATED" badges.
      fileCount: files.length,
      hasTarget: !!instanceUrl,
      hasHint: !!ch.hint,
      paidHints: buildPaidHints(ch, viewer, false),
    };
  }

  // Per-user target instance link
  if (instanceUrl && ch.isPerUserInstance && viewer.username) {
    if (instanceUrl.startsWith('http://') || instanceUrl.startsWith('https://')) {
      try {
        const urlObj = new URL(instanceUrl);
        urlObj.searchParams.set('operative', viewer.username);
        instanceUrl = urlObj.toString();
      } catch {
        instanceUrl = `${instanceUrl}?operative=${viewer.username}`;
      }
    } else if (instanceUrl.startsWith('nc ')) {
      instanceUrl = `${instanceUrl} (User ID: ${viewer.username})`;
    }
  }

  return {
    ...base,
    locked: false,
    description: enhancement?.fullDescription || ch.description,
    hint: ch.hint,
    instanceUrl,
    files,
    fileCount: files.length,
    hasTarget: !!instanceUrl,
    hasHint: !!ch.hint,
    paidHints: buildPaidHints(ch, viewer, true),
  };
}
