import { pickNextFire } from '@heynixie/timers';
import type { QuietMatch } from './quiet-match.ts';

export interface QuietFacts {
  // Nothing before it counts, such as a window that already had its firing.
  readonly afterMs: number;

  // When the user last wrote, or null when they never did.
  readonly lastMessageAtMs: number | null;

  // The IANA zone of the window's times.
  readonly zone: string;
}

export interface NextQuiet {
  // The first moment the conversation is quiet for long enough inside the window, unless the user
  // writes before it.
  readonly atMs: number;

  // When that window closes.
  readonly closesAtMs: number;
}

const MINUTE_MS = 60_000;

// A window opens at most a day before it closes, and a change of the clocks can add an hour or two.
const LONGEST_WINDOW_MS = 27 * 60 * MINUTE_MS;

// The next moment the conversation may be quiet. A window that closes before then is passed over.
export function pickNextQuiet(match: QuietMatch, facts: QuietFacts): NextQuiet | null {
  const quietAtMs =
    facts.lastMessageAtMs === null
      ? facts.afterMs
      : Math.max(facts.afterMs, facts.lastMessageAtMs + match.quietMinutes * MINUTE_MS);

  let opensAtMs = pickOpening(match, facts.zone, quietAtMs - LONGEST_WINDOW_MS);

  while (opensAtMs !== null) {
    const closesAtMs = pickClosing(match, facts.zone, opensAtMs);
    const atMs = Math.max(opensAtMs, quietAtMs);

    if (closesAtMs !== null && atMs < closesAtMs) {
      return { atMs, closesAtMs };
    }

    opensAtMs = pickOpening(match, facts.zone, opensAtMs);
  }

  return null;
}

function pickOpening(match: QuietMatch, zone: string, afterMs: number): number | null {
  const repeat =
    match.byDay === undefined
      ? ({ frequency: 'daily', at: [match.from] } as const)
      : ({ frequency: 'weekly', at: [match.from], byDay: match.byDay } as const);

  const next = pickNextFire(
    'opens',
    { schedule: { repeat, zone, catchUp: 'once' } },
    afterMs,
    zone,
  );

  return next?.scheduledFor ?? null;
}

// A window that closes the day it opens may lie whole in the time the clocks skip, where both its ends
// are one instant. Any other window closes after it opens.
function pickClosing(match: QuietMatch, zone: string, opensAtMs: number): number | null {
  const afterMs = match.from < match.to ? opensAtMs - 1 : opensAtMs;

  const next = pickNextFire(
    'closes',
    { schedule: { repeat: { frequency: 'daily', at: [match.to] }, zone, catchUp: 'once' } },
    afterMs,
    zone,
  );

  return next?.scheduledFor ?? null;
}
