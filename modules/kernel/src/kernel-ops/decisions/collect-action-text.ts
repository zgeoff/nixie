import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { PayloadRead } from '../../core-tier/types.ts';
import type { ActionResult } from '../../types.ts';
import { KERNEL_OP_SCHEMAS } from '../kernel-op-schemas.ts';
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

const SUMMARY_FIELD = z.object({ label: z.string(), value: z.string() });
const SUMMARY = z.object({ sentence: z.string(), fields: z.array(SUMMARY_FIELD) });

function collectSummaryText(facts: ActionTextFacts): string[] {
  if (facts.described?.kind !== 'present' || (facts.isSummaryPrivate && !facts.isAsker)) {
    return [];
  }

  const summary = SUMMARY.safeParse(facts.described.payload).data;

  return summary === undefined
    ? []
    : [summary.sentence, ...summary.fields.map((summaryField) => summaryField.value)];
}

// A routine read or a kind-only result keeps no result, so its payload parses as none.
function collectResultText(facts: ActionTextFacts): string[] {
  if (facts.settled?.kind !== 'present') {
    return [];
  }

  const result = KERNEL_OP_SCHEMAS.resultRead.safeParse(facts.settled.payload).data?.result;

  if (result === undefined || result === null) {
    return [];
  }

  const isPrivate = isPrivateResult(result, facts.isSummaryPrivate || facts.mayBePrivate);

  if (isPrivate && !facts.isAsker) {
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
