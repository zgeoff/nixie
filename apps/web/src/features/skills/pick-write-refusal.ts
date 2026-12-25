import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';

export type WriteRefusal =
  | { readonly kind: 'stale'; readonly version: string | null }
  | { readonly kind: 'problems'; readonly problems: readonly string[] }
  | { readonly kind: 'failed' };

// What a refused save of a skill means for the text you hold. A stale one names the version of your
// skill now, or null when you have none. Every other failure keeps your text and shows the call's own
// words.
export function pickWriteRefusal(error: unknown): WriteRefusal {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return { kind: 'failed' };
  }

  const refusal = error.result.refusal;
  const kind = pickField(refusal, 'kind');
  const version = pickField(refusal, 'version');
  const problems = pickField(refusal, 'problems');

  if (kind === 'stale' && (typeof version === 'string' || version === null)) {
    return { kind: 'stale', version };
  }

  return kind === 'refused' && Array.isArray(problems)
    ? { kind: 'problems', problems: problems.filter((problem) => typeof problem === 'string') }
    : { kind: 'failed' };
}
