import { query } from '@anthropic-ai/claude-agent-sdk';
import { makeListen } from './make-listen.ts';
import type { HarnessSettings, SDKListen } from './types.ts';

export type * from './types.ts';

// The one place that starts Claude Code. Every session runs Haiku 5.5 on a Claude plan with the
// single execute tool.
export function makeClaudeListen(settings: HarnessSettings): SDKListen {
  return makeListen(query, settings);
}
