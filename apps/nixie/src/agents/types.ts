import type { createConversation } from '@heynixie/conversation';
import type { buildNixieAgents } from './build-nixie-agents.ts';

// What finds the thread and the agent of a new call.
export interface CallParentReads {
  readonly ordinary: NonNullable<ReturnType<typeof createConversation>['ordinary']>;
  readonly registry: ReturnType<typeof buildNixieAgents>;
}
