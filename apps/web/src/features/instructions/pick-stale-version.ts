import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';

export interface StaleSave {
  // null once the text was forgotten
  readonly current: number | null;
}

// The version that a save was refused for, or null for any other failure.
export function pickStaleVersion(error: unknown): StaleSave | null {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return null;
  }

  const refusal = error.result.refusal;
  const current = pickField(refusal, 'current');

  if (pickField(refusal, 'kind') !== 'stale') {
    return null;
  }

  return { current: typeof current === 'number' ? current : null };
}
