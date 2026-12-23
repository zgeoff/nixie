import type { NixieEnvSettings } from '../types.ts';

type NetworkSetting = 'NIXIE_HOST_ADDRESSES' | 'NIXIE_EGRESS_DENY' | 'NIXIE_LOCAL_ORIGINS';

export interface NetworkSettings {
  // The host's own addresses, which only a local origin reaches.
  readonly hostAddresses: readonly string[];

  // What nothing ever reaches.
  readonly deniedRanges: readonly string[];

  // The origins that the user runs on this machine.
  readonly localOrigins: readonly string[];
}

// What a start's network may reach. The two lists of ranges stay apart, because a local origin may
// be at one of the host's own addresses and never at a denied one.
export function pickNetworkSettings(
  settings: Partial<Pick<NixieEnvSettings, NetworkSetting>>,
): NetworkSettings {
  return {
    hostAddresses: settings.NIXIE_HOST_ADDRESSES ?? [],
    deniedRanges: settings.NIXIE_EGRESS_DENY ?? [],
    localOrigins: settings.NIXIE_LOCAL_ORIGINS ?? [],
  };
}
