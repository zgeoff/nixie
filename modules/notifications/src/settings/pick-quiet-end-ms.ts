import { pickNextFire } from '@heynixie/timers';
import type { QuietHours } from '../types.ts';

interface QuietFacts {
  readonly quietHours: QuietHours | null;

  // An IANA zone.
  readonly zone: string;
  readonly nowMs: number;
}

// When the quiet hours that hold now end, or null outside them. They hold while their next end comes
// before their next start, so a change of the clock moves both.
export function pickQuietEndMs(facts: QuietFacts): number | null {
  if (facts.quietHours === null) {
    return null;
  }

  const startsAtMs = pickNextMs(facts.quietHours.from, facts);
  const endsAtMs = pickNextMs(facts.quietHours.until, facts);

  return endsAtMs !== null && startsAtMs !== null && endsAtMs < startsAtMs ? endsAtMs : null;
}

function pickNextMs(time: string, facts: QuietFacts): number | null {
  const fire = pickNextFire(
    'quiet-hours',
    { schedule: { repeat: { frequency: 'daily', at: [time] }, zone: facts.zone, catchUp: 'skip' } },
    facts.nowMs,
    facts.zone,
  );

  return fire?.scheduledFor ?? null;
}
