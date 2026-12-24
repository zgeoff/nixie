import type { ModelChoice } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopModel, LoopSettings } from '../types.ts';
import { findRequestStart } from './find-request-start.ts';
import type { RequestStart } from './find-request-start.ts';

export interface RefusalFacts {
  // What the next request would go out on, or null while that isn't known. A wait then stands as it
  // did for the request that failed.
  readonly sendsOn: Pick<LoopModel, 'choice' | 'connectedBy'> | null;
  readonly settings: Pick<LoopSettings, 'minRecheckMs' | 'maxRetryDelayMs'>;
}

// The first refused key asks for the model again at once, because the user may have connected a new
// one since the request began. Refusals in a row then wait a little longer each time, so a thread
// whose feature marks no refusal never sends without a pause.
export function findRefusedUntilMs(
  turn: readonly LoopRecord[],
  facts: RefusalFacts,
): number | null {
  const settings = facts.settings;
  const refusals = collectRefusals(turn, facts);
  const last = refusals.at(-1);

  if (last === undefined || refusals.length < 2) {
    return null;
  }

  const delayMs = settings.minRecheckMs * 2 ** (refusals.length - 2);

  return last.atMs + Math.min(delayMs, settings.maxRetryDelayMs);
}

// The refused keys in a row at the end of the turn that the next request's own choice and connection
// got, so a new key or another choice starts with none.
function collectRefusals(turn: readonly LoopRecord[], facts: RefusalFacts): readonly LoopRecord[] {
  const ends = turn.filter(
    (record) => record.kind === 'request-ended' || record.kind === 'message',
  );

  const sendsOn = facts.sendsOn ?? findSentOn(turn, ends.at(-1));
  const refusals: LoopRecord[] = [];

  // When the request after the one looked at began, or null for the newest.
  let nextStartMs: number | null = null;

  for (const end of ends.toReversed()) {
    const start = findRequestStart(turn, end);
    const isRefusal = end.kind === 'request-ended' && end.error === 'auth';

    // A pause this long is no part of a quick row: whoever chose the model held it back, such as for
    // the hour that a refused key waits.
    const isApart =
      nextStartMs !== null && nextStartMs - end.atMs > 2 * facts.settings.maxRetryDelayMs;

    if (!isRefusal || isApart || start === null || !isSentAlike(start, sendsOn)) {
      break;
    }

    refusals.unshift(end);

    nextStartMs = start.atMs;
  }

  return refusals;
}

function findSentOn(
  turn: readonly LoopRecord[],
  end: LoopRecord | undefined,
): RefusalFacts['sendsOn'] {
  const start = findRequestStart(turn, end);

  return start === null ? null : { choice: start.choice, connectedBy: start.connectedBy ?? null };
}

function isSentAlike(start: RequestStart, sendsOn: RefusalFacts['sendsOn']): boolean {
  return (
    sendsOn !== null &&
    (start.connectedBy ?? null) === sendsOn.connectedBy &&
    isSameChoice(start.choice, sendsOn.choice)
  );
}

function isSameChoice(left: ModelChoice, right: ModelChoice): boolean {
  return (
    left.provider === right.provider &&
    left.model === right.model &&
    left.effort === right.effort &&
    left.cacheFor === right.cacheFor &&
    left.upstream === right.upstream
  );
}
