import type { Call } from '../types';
import type { VoiceConfig } from './voice-config-schema';
import { defaultRingSeconds } from './voice-config-schema';

// How long a ring has left before it ends as missed, from the voice config's `ring_seconds`, and 0
// once the time is up. A device that answers at 0 is too late.
export function countRingLeftMs(
  voice: Pick<VoiceConfig, 'ring_seconds'> | null,
  call: Pick<Call, 'startedAtMs'>,
  nowMs: number,
): number {
  const limitMs = (voice?.ring_seconds ?? defaultRingSeconds) * 1000;

  return Math.max(0, call.startedAtMs + limitMs - nowMs);
}
