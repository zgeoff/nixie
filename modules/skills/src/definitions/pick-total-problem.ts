import { MAX_TOTAL_BYTES } from './constants.ts';

// Count all the files of one skill toward its byte limit.
export function pickTotalProblem(
  byteLengths: readonly number[],
  maxTotalBytes: number = MAX_TOTAL_BYTES,
): string | null {
  const totalBytes = byteLengths.reduce((total, length) => total + length, 0);

  return totalBytes > maxTotalBytes
    ? `the files are past the ${String(maxTotalBytes)}-byte limit in all`
    : null;
}
