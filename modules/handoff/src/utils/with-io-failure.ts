import type { Refused } from '../types';

// An outside failure, such as a full disk or a file that is a folder, becomes a refusal. An error
// with no system code is a bug, and stays thrown.
export async function withIOFailure<T>(fn: () => Promise<T>): Promise<T | Refused<'io-failed'>> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
      return { kind: 'refused', code: 'io-failed', reason: error.message };
    }

    throw error;
  }
}
