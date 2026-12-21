import { isIPRange } from '@heynixie/network';
import type { NixieEnvSettings } from '../types.ts';

export type PickedRanges =
  | { readonly kind: 'picked'; readonly ranges: readonly string[] }
  | { readonly kind: 'invalid'; readonly issue: string };

type RangeSetting = 'NIXIE_HOST_ADDRESSES' | 'NIXIE_EGRESS_DENY';

// The ranges nixie's network never reaches: the host's own addresses, then the deny list. Each
// setting holds addresses or networks, split on commas or spaces.
export function pickDeniedRanges(
  settings: Partial<Pick<NixieEnvSettings, RangeSetting>>,
): PickedRanges {
  const ranges: string[] = [];

  for (const name of ['NIXIE_HOST_ADDRESSES', 'NIXIE_EGRESS_DENY'] as const) {
    const listed = (settings[name] ?? '').split(/[\s,]+/u).filter((range) => range.length > 0);
    const bad = listed.find((range) => !isIPRange(range));

    if (bad !== undefined) {
      return {
        kind: 'invalid',
        issue: `${name} holds ${bad}, which is not an address or a network`,
      };
    }

    ranges.push(...listed);
  }

  return { kind: 'picked', ranges };
}
