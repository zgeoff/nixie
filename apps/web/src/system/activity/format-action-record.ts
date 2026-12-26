import { match } from 'ts-pattern';
import { formatActor } from '../actors/format-actor.ts';
import type { SubjectRef } from '../modules/types.ts';
import type { ActionRecord } from './types.ts';

export interface RulingLine {
  readonly verdict: string;
  readonly text: string;
  readonly credits: readonly SubjectRef[];
}

export interface ActionLine {
  readonly who: string;
  readonly what: string;
  readonly rulings: readonly RulingLine[];
  readonly marks: readonly string[];
}

// One action as plain words, from what the kernel recorded in the clear. A send whose outcome is
// unknown never reads as sent, and a call rejected for an earlier answer names that question and
// never reads as asked again.
export function formatActionRecord(
  record: ActionRecord,
  youID: string,
  labels: ReadonlyMap<string, string>,
): ActionLine {
  return {
    who: formatActor(record.actorID, youID, labels),
    what: `${record.summary?.sentence ?? record.operation} → ${pickOutcome(record)}`,
    rulings: collectDistinctRulings(
      record.rulings.map((entry) => ({
        verdict: match(entry.ruling.kind)
          .with('allow', () => 'allowed')
          .with('deny', () => 'denied')
          .with('ask', () => (record.earlierShortID === undefined ? 'asked you' : 'would ask you'))
          .exhaustive(),
        text: entry.ruling.reason.text,
        credits: entry.ruling.reason.credits.map((credit) => credit.item),
      })),
    ),
    marks: record.sources === 'untraced' ? ['sources untraced'] : [],
  };
}

function pickOutcome(record: ActionRecord): string {
  if (record.earlierShortID !== undefined) {
    return `rejected, as you declined this same action earlier in this run (${record.earlierShortID})`;
  }

  if (record.result !== 'sent' && record.result !== 'sending') {
    return record.result;
  }

  const outcomes = new Set(record.sends.map((send) => send.outcome));

  if (outcomes.has('unknown')) {
    return 'unknown whether it went through';
  }

  if (outcomes.has('pending')) {
    return 'sending';
  }

  if (record.sends.some((send) => send.mayHaveGone === true)) {
    return 'may have been sent, and no more tries';
  }

  if (record.sends.some((send) => send.tooLate === true)) {
    return 'not sent, as the time for it had passed';
  }

  if (outcomes.has('failed')) {
    return 'send failed';
  }

  if (outcomes.has('abandoned')) {
    return 'not sent, and no more tries';
  }

  return 'sent';
}

// The kernel checks an action at more than one phase, and each check that rules the same way says
// the same thing, so a ruling shows once until a later check rules differently.
function collectDistinctRulings(lines: readonly RulingLine[]): readonly RulingLine[] {
  return lines.filter((line, index) => {
    const before = lines[index - 1];

    return before === undefined || JSON.stringify(before) !== JSON.stringify(line);
  });
}
