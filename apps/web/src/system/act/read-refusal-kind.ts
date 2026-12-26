import { pickField } from '../utils/pick-field.ts';
import { ActionFailureError } from './action-failure-error.ts';

// The kind that an operation refused with, such as not-found; null for any other failure.
export function readRefusalKind(error: unknown): string | null {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return null;
  }

  const kind = pickField(error.result.refusal, 'kind');

  return typeof kind === 'string' ? kind : null;
}
