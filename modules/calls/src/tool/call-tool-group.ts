import type { ToolGroup } from '@heynixie/tools/groups';
import { ringToolName } from './build-ring-tool';

// The group that leads the conversation's search to the ring, which stays deferred.
export const callToolGroup: ToolGroup = {
  id: 'calls',
  names: [ringToolName],
  buildText: (ownerName) => `ring ${ownerName} for a voice call when something needs them now.`,
};
