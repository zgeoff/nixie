import { isDeepStrictEqual } from 'node:util';
import type { JsonValue } from '@heynixie/kernel';
import type { z } from 'zod';
import { formatSortedJSON } from './format-sorted-json.ts';
import type { WaitDraft, WaitRow } from './types.ts';

type StandingWait = Pick<
  WaitRow,
  'wait_id' | 'trigger_name' | 'thread_id' | 'since_ms' | 'until_ms' | 'broken'
>;

export interface AskedChange {
  // The wait under the draft's key, or null, and what it asks for, or undefined.
  readonly standing: StandingWait | null;
  readonly standingMatch: JsonValue | undefined;
  readonly timing?: z.ZodType | undefined;
  readonly draft: Pick<WaitDraft, 'owner' | 'threadID' | 'when' | 'untilMs'>;
  readonly nowMs: number;
}

interface WaitChange {
  // The standing wait that goes on under its ID, or null for a new one.
  readonly waitID: string | null;

  // Whether a wait stands that this one takes the place of.
  readonly endsStanding: boolean;
  readonly sinceMs: number;
  readonly untilMs: number | null;

  // Whether the feature that offers the trigger hears of it.
  readonly tellsSource: boolean;
}

// What setting a wait does to the one that stands under its key. One for the same trigger and thread
// goes on, and asked for the same match it keeps its start, and the end that an asker's feature gave.
export function pickWaitChange(asked: AskedChange): WaitChange {
  const standing = asked.standing;
  const draft = asked.draft;

  const goesOn =
    standing !== null &&
    standing.trigger_name === draft.when.on &&
    standing.thread_id === draft.threadID;

  const isSameMatch =
    goesOn &&
    asked.standingMatch !== undefined &&
    formatSortedJSON(asked.standingMatch) === formatSortedJSON(draft.when.match);

  const keptEndMs = isSameMatch && draft.owner === 'asker' ? standing.until_ms : null;

  return {
    waitID: goesOn ? standing.wait_id : null,
    endsStanding: standing !== null && !goesOn,
    sinceMs: isSameMatch ? standing.since_ms : asked.nowMs,
    untilMs: draft.untilMs ?? keptEndMs,

    // A wait that broke may have lost what its source kept for it.
    tellsSource: !goesOn || standing.broken !== null || (!isSameMatch && !isSameTiming(asked)),
  };
}

function isSameTiming(asked: AskedChange): boolean {
  if (asked.timing === undefined || asked.standingMatch === undefined) {
    return false;
  }

  const kept = asked.timing.safeParse(asked.standingMatch);
  const next = asked.timing.safeParse(asked.draft.when.match);

  return kept.success && next.success && isDeepStrictEqual(kept.data, next.data);
}
