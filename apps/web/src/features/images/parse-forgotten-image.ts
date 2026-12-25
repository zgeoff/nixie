import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';

export interface ForgottenImage {
  readonly kind: 'forgotten';

  // the image that it was edited from, or null for one that was no edit
  readonly fromImageID: string | null;
}

// What nixie still says of an image when it refuses a read of it as forgotten; null for any other
// failure.
export function parseForgottenImage(error: unknown): ForgottenImage | null {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return null;
  }

  const refusal = error.result.refusal;

  if (pickField(refusal, 'kind') !== 'forgotten') {
    return null;
  }

  const fromImageID = pickField(refusal, 'fromImageID');

  return { kind: 'forgotten', fromImageID: typeof fromImageID === 'string' ? fromImageID : null };
}
