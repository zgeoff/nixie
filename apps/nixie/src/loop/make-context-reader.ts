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

  // How many moments the week has, for the conversation.
  readonly readWeekLine: (wired: WiredRead) => Promise<string>;

  // What a task's thread was given to read.
  readonly readTaskContext: (wired: WiredRead, threadID: string) => Promise<TaskContext>;
}

// Reads the context sources of a thread: its status lines, then the skills for the conversation, then
// memory, then the week's count of moments. A task reads memory only when it was given it, and no count.
export function makeContextReader(needs: ContextReaderNeeds): AgentOptions<never>['readContext'] {
  const status = { nowMs: needs.nowMs, ownerName: needs.ownerName };

  const remember = makeMemoryContext({
    includesThread: () => true,
    includesStatus: (threadID) => threadID === CONVERSATION_THREAD_ID,
    nowMs: needs.nowMs,
    ownerName: needs.ownerName,
  });

  return async (wired, feature, threadID) => {
    if (feature !== TASKS_FEATURE) {
      const weekLine = await needs.readWeekLine(wired);

      return [
        makeStatusContext({ ...status, version: NIXIE_VERSION }),
        needs.skillCatalog,
        remember,
        makeWeekSource(weekLine),
      ];
    }

    const context = await needs.readTaskContext(wired, threadID);

    const opening = makeStatusContext({ ...status, version: null });

    return context.memory ? [opening, remember] : [opening];
  };
}

// The week's count, as one more status line of a transcript that opens.
function makeWeekSource(weekLine: string): ContextSource {
  return (query) => {
    const block = { title: 'Status', text: weekLine, sources: [], isStatus: true } as const;
    const blocks = query.opening === null ? [] : [block];

    return Promise.resolve(blocks);
  };
}
