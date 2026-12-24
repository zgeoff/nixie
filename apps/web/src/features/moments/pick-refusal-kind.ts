import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';

// Why nixie refused a call about a moment, such as not-found; null for any other failure.
export function pickRefusalKind(error: unknown): string | null {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return null;
  }

  const kind = pickField(error.result.refusal, 'kind');

  return typeof kind === 'string' ? kind : null;
}
