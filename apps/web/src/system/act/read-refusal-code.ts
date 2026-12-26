import { pickField } from '../utils/pick-field.ts';
import { ActionFailureError } from './action-failure-error.ts';

// The code an operation refused with, such as STALE_VERSION; null for any other failure.
export function readRefusalCode(error: unknown): string | null {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return null;
  }

  const code = pickField(error.result.refusal, 'code');

  return typeof code === 'string' ? code : null;
}
