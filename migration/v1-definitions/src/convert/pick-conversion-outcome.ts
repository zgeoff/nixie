import type { ConversionItem, ConversionResult } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';

export interface ConversionOutcome {
  readonly bucket: 'applied' | 'pending' | 'unrepresentable';
  readonly item: ConversionItem;
}

// Where one act's result goes in the report. An operation can answer done and still not apply, as
// skills.write does for a stale or refused write, so the value decides.
export function pickConversionOutcome(what: string, result: ConversionResult): ConversionOutcome {
  return match(result)
    .with({ kind: 'done' }, (done) => pickDoneOutcome(what, done.value))
    .with({ kind: 'asked' }, (asked) => ({
      bucket: 'pending' as const,
      item: { what, detail: `waits for your answer to question ${asked.questionShortID}` },
    }))
    .with({ kind: 'refused' }, { kind: 'denied' }, { kind: 'invalid' }, (failed) => ({
      bucket: 'unrepresentable' as const,
      item: { what, detail: `${failed.kind}: ${failed.detail}` },
    }))
    .exhaustive();
}

function pickDoneOutcome(what: string, value: unknown): ConversionOutcome {
  const kind = isRecord(value) ? value['kind'] : undefined;
  const problems = isRecord(value) ? value['problems'] : undefined;

  if (kind === 'refused') {
    const listed = Array.isArray(problems)
      ? problems.filter((problem) => typeof problem === 'string')
      : [];

    return { bucket: 'unrepresentable', item: { what, detail: `refused: ${listed.join('; ')}` } };
  }

  if (kind === 'stale') {
    return {
      bucket: 'unrepresentable',
      item: { what, detail: 'stale: another change to it landed first' },
    };
  }

  return {
    bucket: 'applied',
    item: { what, detail: kind === 'unchanged' ? 'already held' : 'converted' },
  };
}
