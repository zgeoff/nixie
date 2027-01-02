import { match } from 'ts-pattern';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';

// Why the preview can't show your draft, or null for any other failure. nixie's own sentence for these
// tells a model which tool to use next, so the page says it to you instead.
export function describeDraftRefusal(error: unknown): string | null {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return null;
  }

  return match(pickField(error.result.refusal, 'kind'))
    .with(
      'stale',
      () =>
        'This text changed after you started to edit it, so the preview can’t show your draft. Your draft is kept. Press Save to choose whether it replaces the newer text.',
    )
    .with(
      'unknown-name',
      () =>
        'Your draft names a part or a value that this prompt doesn’t have, so the preview can’t show it. Check the names between {{ and }}.',
    )
    .otherwise(() => null);
}
