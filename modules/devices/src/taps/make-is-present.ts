import type { Presence } from '@heynixie/kernel';
import type { TapLevel } from '../types.ts';
import { parseTapEvidence } from './parse-tap-evidence.ts';

// Whether a presence meets the level that an action takes: recent takes a tap or the window that one
// opened, and every-time a tap alone. The guard has already judged the passkey and the time.
export function makeIsPresent(transport: string) {
  return (presence: Presence, level: TapLevel): boolean => {
    const evidence = parseTapEvidence(presence, transport);

    return evidence !== null && (level === 'recent' || evidence.kind === 'tap');
  };
}
