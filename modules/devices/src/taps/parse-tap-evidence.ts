import type { Presence } from '@heynixie/kernel';
import { tapEvidence } from './tap-evidence.ts';
import type { TapEvidence } from './tap-evidence.ts';

// The tap that a presence stands for, or null for a presence that this service didn't give.
export function parseTapEvidence(presence: Presence, transport: string): TapEvidence | null {
  if (presence.transport !== transport) {
    return null;
  }

  const parsed = tapEvidence.safeParse(presence.evidence);

  return parsed.success ? parsed.data : null;
}
