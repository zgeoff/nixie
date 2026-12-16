import type { Hold, HoldAnswer } from '../types.ts';

// How this page's answer to a hold ended. failed means the answer got no reply nixie confirmed.
export type AnswerResult =
  | { readonly kind: 'answered'; readonly answer: HoldAnswer }
  | { readonly kind: 'closed'; readonly text: string }
  | { readonly kind: 'failed' };

export interface TrackedHold {
  readonly hold: Hold;
  readonly result: AnswerResult;
}

export type CardOutcome =
  | { readonly kind: 'answered'; readonly answer: HoldAnswer }
  | { readonly kind: 'closed'; readonly text: string }
  | { readonly kind: 'unknown' };

export interface ApprovalCardView {
  readonly hold: Hold;

  // null while the hold still waits for the owner
  readonly outcome: CardOutcome | null;
}

// The cards the page shows: each hold that still waits, then each hold this page answered, in the
// order it answered them. A hold whose answer failed stays answerable while it waits; once it
// leaves the list, its card stays and says nixie never confirmed how it ended.
export function pickApprovalCards(
  listed: readonly Hold[],
  tracked: readonly TrackedHold[],
): ApprovalCardView[] {
  const latest = new Map(tracked.map((entry) => [entry.hold.holdID, entry]));
  const listedIDs = new Set(listed.map((hold) => hold.holdID));

  const waiting = listed
    .filter((hold) => {
      const kind = latest.get(hold.holdID)?.result.kind;

      return kind === undefined || kind === 'failed';
    })
    .map((hold) => ({ hold, outcome: null }));

  const ended = [...latest.values()].flatMap((entry): ApprovalCardView[] => {
    if (entry.result.kind === 'failed') {
      return listedIDs.has(entry.hold.holdID)
        ? []
        : [{ hold: entry.hold, outcome: { kind: 'unknown' } }];
    }

    return [{ hold: entry.hold, outcome: entry.result }];
  });

  return [...waiting, ...ended];
}
