import type { StoredScript } from '../state/read-script.ts';
import type { ScriptEnd } from '../types.ts';

// Why a script can't go on with what is left of it, or null while all of it is there.
export function pickGone(stored: StoredScript): ScriptEnd | null {
  if (stored.code === null) {
    return { state: 'stopped', why: 'it was forgotten' };
  }

  return stored.isMissingAnswer
    ? { state: 'stopped', why: 'something it relied on was forgotten' }
    : null;
}
