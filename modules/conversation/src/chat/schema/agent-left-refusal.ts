import { z } from 'zod';

// The conversation's first agent left the thread, or was retired, so nothing said to it is read.
export const agentLeftRefusal = z.object({ kind: z.literal('agent-left') });

export const AGENT_LEFT_TEXT =
  'That agent has left the conversation. Open the thread and write to the agents that are there.';
