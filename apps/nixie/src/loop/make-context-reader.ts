import type { AgentOptions, ContextSource } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { WiredRead, WiredReadPort } from '@heynixie/kernel';
import { makeMemoryContext } from '@heynixie/memory';
import { makeModelsContext } from '@heynixie/models';
import { NIXIE_VERSION } from '../nixie-version.ts';
import { makeStatusContext } from './make-status-context.ts';
import type { StatusContextOptions } from './make-status-context.ts';

interface ContextAccess {
  readonly memory: boolean;
  readonly skills: boolean;
  readonly moments: boolean;
  readonly connectionStatus: boolean;
  readonly modelStatus: boolean;
}

export interface ContextReaderNeeds extends Omit<StatusContextOptions, 'version'> {
  readonly readSkills: ContextSource;
  readonly readSharedMemory?: (wired: WiredRead, threadID: string) => Promise<boolean>;

  // How many moments the week has, for the conversation.
  readonly readWeekLine: (wired: WiredRead) => Promise<string>;

  // The Google accounts that are broken, off or about to end.
  readonly googleStatus: ContextSource;

  // A fresh random ID, for the tags around each memory's words.
  readonly newID: () => string;
  readonly readAccess?: WiredReadPort<[inboxID: string], ContextAccess | null>;
}

// Reads the context sources of a thread: its status lines, with those of the Google accounts, then the
// skills it has, then memory and the week's count of moments.
export function makeContextReader(needs: ContextReaderNeeds): AgentOptions<never>['readContext'] {
  const status = { nowMs: needs.nowMs, ownerName: needs.ownerName };

  const memory = {
    includesThread: () => true,
    conversationThreadID: CONVERSATION_THREAD_ID,
    nowMs: needs.nowMs,
    newID: needs.newID,
    ownerName: needs.ownerName,
  };

  const remember = makeMemoryContext({
    ...memory,
    includesStatus: (threadID) => threadID === CONVERSATION_THREAD_ID,
    includesNews: (threadID) => threadID === CONVERSATION_THREAD_ID,
    relatedAfter: [
      'reminders.set',
      'conversation.create',
      'coding.start',
      'skills.write',
      'skills.edit',
    ],
  });

  const rememberInThread = makeMemoryContext({
    ...memory,
    includesStatus: () => true,
    includesNews: (threadID) => threadID === CONVERSATION_THREAD_ID,
    relatedAfter: [
      'reminders.set',
      'conversation.create',
      'coding.start',
      'skills.write',
      'skills.edit',
    ],
  });

  const warnOfKey = makeModelsContext({ ownerName: needs.ownerName });

  return async (wired, _feature, threadID) => {
    if (needs.readAccess !== undefined) {
      const access = await needs.readAccess(wired, threadID);

      if (access === null) {
        return [];
      }

      const weekLine = access.moments ? await needs.readWeekLine(wired) : null;

      return [
        makeStatusContext({ ...status, version: NIXIE_VERSION }),
        ...(access.modelStatus ? [warnOfKey] : []),
        ...(access.connectionStatus ? [needs.googleStatus] : []),
        ...(access.skills ? [needs.readSkills] : []),
        ...(access.memory ? [rememberInThread] : []),
        ...(weekLine === null ? [] : [makeWeekSource(weekLine)]),
      ];
    }

    const weekLine = await needs.readWeekLine(wired);
    const sharedMemory = await needs.readSharedMemory?.(wired, threadID);

    const hasMemory = sharedMemory ?? true;

    return [
      makeStatusContext({ ...status, version: NIXIE_VERSION }),
      warnOfKey,
      needs.googleStatus,
      needs.readSkills,
      ...(hasMemory ? [remember] : []),
      makeWeekSource(weekLine),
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
