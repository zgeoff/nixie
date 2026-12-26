import { isRecord } from '@zgeoff/std';

// A lock that you pressed and nixie has not answered.
export interface PendingLock {
  readonly sessionID: string;
  readonly clientActionID: string;
}

// The pressed lock that a stored text holds, or null for a text that is none.
export function parsePendingLock(text: string | null): PendingLock | null {
  const stored = parseJSON(text ?? 'null');

  return isRecord(stored) &&
    typeof stored['sessionID'] === 'string' &&
    typeof stored['clientActionID'] === 'string'
    ? { sessionID: stored['sessionID'], clientActionID: stored['clientActionID'] }
    : null;
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
