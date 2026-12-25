import type { DownPart } from './collect-down-parts.ts';

export type HealthStatus = 'ready' | 'degraded' | 'unready';

// A degraded nixie still answers, but a part of it is down, so it fails the check as an unready one
// does. The refusal names each part that is down.
export function pickHealthRefusal(
  status: HealthStatus,
  downParts: readonly DownPart[],
): string | null {
  if (status === 'ready') {
    return null;
  }

  const parts = downParts.map((down) => `${down.part} (${down.reason})`);
  const named = parts.length === 0 ? ', and its log names no part' : `: ${parts.join(', ')}`;

  return `nixie reports ${status}${named}`;
}
