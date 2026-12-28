import type { StoredScript } from '../state/read-script.ts';
import type { ScriptEnd } from '../types.ts';

// Why a script can't go on with what is left of it, or null while all of it is there.
export function pickGone(stored: Pick<StoredScript, 'code' | 'isMissingAnswer'>): ScriptEnd | null {
  if (stored.code === null) {
    return { state: 'stopped', why: 'the script code is unavailable' };
  }

  return stored.isMissingAnswer
    ? { state: 'stopped', why: 'the answer to an earlier call is unavailable' }
    : null;
}
