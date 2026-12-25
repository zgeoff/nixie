import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';

// The kind that a skills operation refused with, such as not-found; null for any other failure.
export function readRefusalKind(error: unknown): string | null {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return null;
  }

  const kind = pickField(error.result.refusal, 'kind');

  return typeof kind === 'string' ? kind : null;
}
