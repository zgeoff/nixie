import { retryDelaysMs } from './constants.ts';

export function hasRetryLeft(attempts: number): boolean {
  return attempts >= 1 && retryDelaysMs[attempts - 1] !== undefined;
}
