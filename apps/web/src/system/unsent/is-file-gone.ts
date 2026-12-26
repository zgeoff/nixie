import { ActionFailureError } from '../act/action-failure-error.ts';
import { pickField } from '../utils/pick-field.ts';

// Whether nixie posted nothing because it no longer has a file that the message names.
export function isFileGone(error: unknown): boolean {
  return (
    error instanceof ActionFailureError &&
    error.result.kind === 'refused' &&
    pickField(error.result.refusal, 'kind') === 'no-file'
  );
}
