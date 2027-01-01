import { z } from 'zod';
import { AGENT_LEFT_TEXT, agentLeftRefusal } from './agent-left-refusal.ts';

export const unknownThreadRefusal = z.object({ kind: z.literal('unknown-thread') });
export const UNKNOWN_THREAD_TEXT = 'Choose an existing thread.';

// Why a control of a thread that wakes or resets an agent did nothing.
export const threadControlRefusal = z.discriminatedUnion('kind', [
  unknownThreadRefusal,
  agentLeftRefusal,
]);

export function describeThreadControlRefusal(
  refused: z.infer<typeof threadControlRefusal>,
): string {
  return refused.kind === 'agent-left' ? AGENT_LEFT_TEXT : UNKNOWN_THREAD_TEXT;
}
