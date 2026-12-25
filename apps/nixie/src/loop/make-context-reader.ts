import type { AgentOptions, ContextSource } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import { makeMemoryContext } from '@heynixie/memory';
import type { TaskContext } from '@heynixie/tasks';
import { NIXIE_VERSION } from '../nixie-version.ts';
import { TASKS_FEATURE } from '../start/constants.ts';
import { makeStatusContext } from './make-status-context.ts';
import type { StatusContextOptions } from './make-status-context.ts';

export interface ContextReaderNeeds extends Omit<StatusContextOptions, 'version'> {
  readonly skillCatalog: ContextSource;

  // A fresh random ID, for the tags around each memory's words.
  readonly newID: () => string;

  // What a task's thread was given to read.
  readonly readTaskContext: (wired: WiredRead, threadID: string) => Promise<TaskContext>;
}

// Reads the context sources of a thread: its status lines, then the skills for the conversation, then
// memory. A task reads memory only when it was given it.
export function makeContextReader(needs: ContextReaderNeeds): AgentOptions<never>['readContext'] {
  const status = { nowMs: needs.nowMs, ownerName: needs.ownerName };

  const remember = makeMemoryContext({
    includesThread: () => true,
    includesStatus: (threadID) => threadID === CONVERSATION_THREAD_ID,
    includesNews: (threadID) => threadID === CONVERSATION_THREAD_ID,
    relatedAfter: ['reminders.set', 'tasks.create', 'coding.start', 'skills.write', 'skills.edit'],
    conversationThreadID: CONVERSATION_THREAD_ID,
    nowMs: needs.nowMs,
    newID: needs.newID,
    ownerName: needs.ownerName,
  });

  return async (wired, feature, threadID) => {
    if (feature !== TASKS_FEATURE) {
      return [
        makeStatusContext({ ...status, version: NIXIE_VERSION }),
        needs.skillCatalog,
        remember,
      ];
    }

    const context = await needs.readTaskContext(wired, threadID);

    const opening = makeStatusContext({ ...status, version: null });

    return context.memory ? [opening, remember] : [opening];
  };
}
