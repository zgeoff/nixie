import type { NixieEnvSettings } from '../types.ts';

type RangeSetting = 'NIXIE_HOST_ADDRESSES' | 'NIXIE_EGRESS_DENY';

// The ranges nixie's network never reaches: the host's own addresses, then the deny list.
export function pickDeniedRanges(
  settings: Partial<Pick<NixieEnvSettings, RangeSetting>>,
): readonly string[] {
  return [...(settings.NIXIE_HOST_ADDRESSES ?? []), ...(settings.NIXIE_EGRESS_DENY ?? [])];
}
