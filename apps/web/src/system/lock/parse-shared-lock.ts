import { isRecord } from '@zgeoff/std';

// A session's lock as one tab leaves it for the others.
export interface SharedLock {
  readonly sessionID: string;
  readonly lockNumber: number;
  readonly isLocked: boolean;
  readonly afterMinutes: number | null;

  // on this computer's clock, which every tab reads
  readonly deadlineAtMs: number | null;
}

// The lock that a stored text holds, or null for a text that is none.
export function parseSharedLock(text: string | null): SharedLock | null {
  const stored = parseJSON(text ?? 'null');

  if (
    !isRecord(stored) ||
    typeof stored['sessionID'] !== 'string' ||
    typeof stored['lockNumber'] !== 'number' ||
    typeof stored['isLocked'] !== 'boolean' ||
    !isNumberOrNull(stored['afterMinutes']) ||
    !isNumberOrNull(stored['deadlineAtMs'])
  ) {
    return null;
  }

  return {
    sessionID: stored['sessionID'],
    lockNumber: stored['lockNumber'],
    isLocked: stored['isLocked'],
    afterMinutes: stored['afterMinutes'],
    deadlineAtMs: stored['deadlineAtMs'],
  };
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isNumberOrNull(value: unknown): value is number | null {
  return value === null || typeof value === 'number';
}
