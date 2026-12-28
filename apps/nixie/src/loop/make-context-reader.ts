import type { AgentOptions, ContextSource } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import { makeMemoryContext } from '@heynixie/memory';
import { makeModelsContext } from '@heynixie/models';
import type { TaskContext } from '@heynixie/tasks';
import { NIXIE_VERSION } from '../nixie-version.ts';
import { TASKS_FEATURE } from '../start/constants.ts';
import type { ThreadScope } from '../threads/make-thread-scope.ts';
import { makeStatusContext } from './make-status-context.ts';
import type { StatusContextOptions } from './make-status-context.ts';

export interface ContextReaderNeeds extends Omit<StatusContextOptions, 'version'> {
  readonly readSkills: ContextSource;

  // How many moments the week has, for the conversation.
  readonly readWeekLine: (wired: WiredRead) => Promise<string>;

  // The Google accounts that are broken, off or about to end.
  readonly googleStatus: ContextSource;

  // A fresh random ID, for the tags around each memory's words.
  readonly newID: () => string;

  // What a thread may do now, or null for a thread nixie doesn't know.
  readonly readAllowed: (
    wired: WiredRead,
    threadID: string,
  ) => Promise<{ readonly operations: readonly string[] } | null>;

  // What a thread reads of the user's own context.
  readonly readScope: (wired: WiredRead, threadID: string) => Promise<ThreadScope>;

  // What a task's thread was given to read.
  readonly readTaskContext: (wired: WiredRead, threadID: string) => Promise<TaskContext>;
}

// Reads the context sources of a thread, in the order the model reads them. Each needs the operation
// that reads the same thing, so a thread held to a few tools is told nothing of the rest. A task reads
// memory only when it was given it, and no count of moments.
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

  const warnOfKey = makeModelsContext({ ownerName: needs.ownerName });

  return async (wired, feature, threadID) => {
    const scope = await needs.readScope(wired, threadID);

    // A blind review is told only what it was asked.
    if (scope === 'blind') {
      return [];
    }

    const allowed = await needs.readAllowed(wired, threadID);

    const give = (operation: string, source: ContextSource) =>
      allowed?.operations.includes(operation) === true ? [source] : [];

    if (feature !== TASKS_FEATURE) {
      const weekLine = await needs.readWeekLine(wired);

      return [
        makeStatusContext({ ...status, version: NIXIE_VERSION }),
        ...give('models.context', warnOfKey),
        ...give('google.read-status', needs.googleStatus),
        ...give('skills.read', needs.readSkills),
        ...give('memory.context', remember),
        ...give('moments.find', makeWeekSource(weekLine)),
      ];
    }

    const context = await needs.readTaskContext(wired, threadID);

    return [
      makeStatusContext({ ...status, version: null }),
      ...give('google.read-status', needs.googleStatus),
      ...give('skills.read', needs.readSkills),
      ...(context.memory ? give('memory.context', remember) : []),
    ];
  };
}

// The week's count, as one more status line of a transcript that opens.
function makeWeekSource(weekLine: string): ContextSource {
  return (query) => {
    const block = { title: 'Status', text: weekLine, isStatus: true } as const;
    const blocks = query.opening === null ? [] : [block];

    return Promise.resolve(blocks);
  };
}
