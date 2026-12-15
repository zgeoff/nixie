import { callToolGroup } from '@heynixie/calls';
import type { ToolGroup } from '@heynixie/tools/groups';
import { walletToolGroup } from '@heynixie/wallet';

interface ToolGroupsConfig {
  readonly voice?: unknown;
  readonly wallet?: unknown;
}

export function buildToolGroups(config: ToolGroupsConfig): readonly ToolGroup[] {
  return [
    ...(config.voice === undefined ? [] : [callToolGroup]),
    ...(config.wallet === undefined ? [] : [walletToolGroup]),
  ];
}
