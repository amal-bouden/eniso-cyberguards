/**
 * Paid hints. Stored on Challenge.hints as JSON: [{ "text": "...", "cost": 20 }].
 * The text is only sent to a member after they unlock (pay for) that hint; the
 * cost is subtracted from their score (see the scoreboard).
 */
export interface PaidHint {
  text: string;
  cost: number;
}

export function parseHints(raw: string | null | undefined): PaidHint[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data
      .filter((h) => h && typeof h.text === 'string' && h.text.trim())
      .map((h) => ({ text: String(h.text), cost: Math.max(0, Math.floor(Number(h.cost) || 0)) }));
  } catch {
    return [];
  }
}

/** Validates hints from an admin import and returns the JSON to store (or null). */
export function serializeHints(input: unknown): string | null {
  if (!Array.isArray(input)) return null;
  const hints = parseHints(JSON.stringify(input));
  return hints.length ? JSON.stringify(hints) : null;
}
