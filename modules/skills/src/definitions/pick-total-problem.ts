import { MAX_TOTAL_BYTES } from './constants.ts';

// Count all the files of one skill toward its byte limit.
export function pickTotalProblem(byteLengths: readonly number[]): string | null {
  const totalBytes = byteLengths.reduce((total, length) => total + length, 0);

  return totalBytes > MAX_TOTAL_BYTES
    ? `the files are past the ${String(MAX_TOTAL_BYTES)}-byte limit in all`
    : null;
}
