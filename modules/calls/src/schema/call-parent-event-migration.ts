import type { EventMigration } from '@heynixie/kernel';
import { CALL_KINDS } from '../constants.ts';

// Every call before calls named their thread belonged to the original thread, whose ID and first
// inbox are both this. No record says which agent was on one.
const ORIGINAL_THREAD = 'conversation';

export const CALL_PARENT_EVENT_MIGRATION: EventMigration = {
  name: 'name-call-parent',
  kinds: [CALL_KINDS.opened],
  up: (event) => ({
    ...event,
    clear: {
      parentThreadID: ORIGINAL_THREAD,
      agentID: null,
      agentInboxID: ORIGINAL_THREAD,
      ...event.clear,
    },
  }),
};
