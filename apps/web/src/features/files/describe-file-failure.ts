import { ORPCError } from '@orpc/client';
import { pickField } from '../../system/utils/pick-field.ts';

// Why a file shows no bytes: forgotten only when nixie refused the read because the file is gone.
export function describeFileFailure(error: unknown): string {
  if (!(error instanceof ORPCError) || error.code !== 'NOT_DONE') {
    return 'Unavailable';
  }

  const result: unknown = error.data;

  const isGone =
    pickField(result, 'kind') === 'refused' &&
    pickField(pickField(result, 'refusal'), 'kind') === 'not-found';

  return isGone ? 'Forgotten' : 'Unavailable';
}
