import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';

export type SaveOutcome =
  | { readonly kind: 'stale'; readonly current: number }
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged'; readonly detail: string }
  | { readonly kind: 'failed' };

// What a refused save of a rule means for the draft the owner holds. Any other failure keeps the
// draft and shows the call's own error.
export function pickSaveOutcome(error: unknown): SaveOutcome {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return { kind: 'failed' };
  }

  const refusal = error.result.refusal;
  const code = pickField(refusal, 'code');
  const current = pickField(refusal, 'current');
  const detail = pickField(refusal, 'detail');

  if (code === 'stale' && typeof current === 'number') {
    return { kind: 'stale', current };
  }

  if (code === 'unchanged' || code === 'missing') {
    return { kind: code };
  }

  return code === 'damaged' && typeof detail === 'string'
    ? { kind: 'damaged', detail }
    : { kind: 'failed' };
}
