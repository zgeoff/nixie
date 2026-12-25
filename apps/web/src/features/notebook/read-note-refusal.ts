import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';

// Why the notebook refused, such as not-found; null for any other failure.
export function readNoteRefusal(error: unknown): string | null {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return null;
  }

  const kind = pickField(error.result.refusal, 'kind');

  return typeof kind === 'string' ? kind : null;
}
