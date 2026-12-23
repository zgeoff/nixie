import { isRecord } from '@zgeoff/std';
import { isMatching, match } from 'ts-pattern';
import { ACTION_SETTLED } from '../../act/constants.ts';
import { parseActionPayload } from '../../act/parse-action-payload.ts';
import { parseOrNull } from '../../act/parse-or-null.ts';
import { parseSummary } from '../../act/parse-summary.ts';
import type { PayloadRead } from '../../core-tier/types.ts';
import type { ActionResult } from '../../types.ts';
import { isPrivateResult } from './is-private-result.ts';

export interface ActionTextFacts {
  // The settled payload, or null when the log no longer holds the result.
  readonly settled: PayloadRead | null;

  // The described payload, or null when the action kept no words or this reader may not see them.
  readonly described: PayloadRead | null;
  readonly isSummaryPrivate: boolean;

  // True when the operation may keep a result private. A read keeps no summary to mark its refusal
  // or failure private, so this marks them.
  readonly mayBePrivate: boolean;
  readonly isAsker: boolean;
}

// The string values of the scrubbed result and the summary's sentence and field values. The input
// is never scrubbed, so it stays out, as do keys, the result's kind and its action ID.
export function collectActionText(facts: ActionTextFacts): string[] {
  return [...collectSummaryText(facts), ...collectResultText(facts)];
}

function collectSummaryText(facts: ActionTextFacts): string[] {
  if (facts.isSummaryPrivate && !facts.isAsker) {
    return [];
  }

  const summary = parseSummary(facts.described);

  return summary === null
    ? []
    : [
        summary.sentence,
        ...summary.fields.flatMap((line) => ('value' in line ? [line.value] : [])),
      ];
}

// A routine read or a kind-only result keeps no result, so its payload parses as none.
function collectResultText(facts: ActionTextFacts): string[] {
  const settled = facts.settled;

  if (settled?.kind !== 'present') {
    return [];
  }

  const stored = parseOrNull(() => parseActionPayload(ACTION_SETTLED, settled.payload));

  // A damaged result has no text to search, and never fails the search.
  if (stored === null || !('result' in stored)) {
    return [];
  }

  const result = stored.result;
  const isPrivate = isPrivateResult(result, facts.isSummaryPrivate || facts.mayBePrivate);

  const isPrivateFailure =
    isMatching({ kind: 'failed', isPrivate: true }, result) ||
    isMatching({ kind: 'sent', isPrivate: true, outcome: { kind: 'failed' } }, result);

  // Why a private action failed can quote a private line, which no search finds.
  if (isPrivateFailure || (isPrivate && !facts.isAsker)) {
    return [];
  }

  return collectScrubbedText(result);
}

// Only the parts the kernel scrubs as they come from a feature, an outside service or the user.
function collectScrubbedText(result: ActionResult): string[] {
  return match(result)
    .with({ kind: 'done' }, (done) => collectStrings(done.value))
    .with({ kind: 'refused' }, (refused) => [
      ...collectStrings(refused.refusal),
      ...(refused.sentence === undefined ? [] : [refused.sentence]),
    ])
    .with({ kind: 'failed' }, (failed) => [failed.reason])
    .with({ kind: 'sent' }, (sent) =>
      match(sent.outcome)
        .with({ kind: 'done' }, (outcome) => collectStrings(outcome.sent))
        .with({ kind: 'failed' }, (outcome) => [outcome.reason])
        .otherwise(() => []),
    )
    .otherwise(() => []);
}

function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) => collectStrings(item));
  }

  if (isRecord(value)) {
    return Object.values(value).flatMap((item) => collectStrings(item));
  }

  return [];
}
