import type { OpenedFile } from '@heynixie/contract';
import { pickField } from '../../system/utils/pick-field.ts';

// Why a file shows no bytes: forgotten only when nixie refused to open it because no such file is
// left to open. A thrown error, such as a dropped connection, is unavailable.
export function describeFileFailure(failure: OpenedFile | Error): string {
  const result = failure instanceof Error ? null : pickField(failure, 'result');

  const isGone =
    pickField(result, 'kind') === 'refused' &&
    pickField(pickField(result, 'refusal'), 'kind') === 'no-file';

  return isGone ? 'Forgotten' : 'Unavailable';
}
