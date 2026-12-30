import type { AgentOptions, ContextSource } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Actor, WiredRead, WiredReadPort } from '@heynixie/kernel';
import { makeMemoryContext } from '@heynixie/memory';
import { makeModelsContext } from '@heynixie/models';
import { NIXIE_VERSION } from '../nixie-version.ts';
import { makeStatusContext } from './make-status-context.ts';
import type { StatusContextOptions } from './make-status-context.ts';

interface ContextAccess {
  readonly memory: boolean;

  // whether the thread is the conversation, which hears what changed in memory outside it
  readonly hearsNews: boolean;
  readonly recall: boolean;
  readonly skills: boolean;
  readonly moments: boolean;
  readonly connectionStatus: boolean;
  readonly modelStatus: boolean;

  // the actor of the thread's agent, whose reach the week's count takes
  readonly actorID: string;
}

export interface ContextReaderNeeds extends Omit<StatusContextOptions, 'version'> {
  readonly readSkills: ContextSource;

  // How many moments the week has, among those this actor may read, for the conversation.
  readonly readWeekLine: (wired: WiredRead, actor: Pick<Actor, 'id'>) => Promise<string>;

  // The Google accounts that are broken, off or about to end.
  readonly googleStatus: ContextSource;

  // A fresh random ID, for the tags around each memory's words.
  readonly newID: () => string;
  readonly readAccess: WiredReadPort<[inboxID: string], ContextAccess | null>;
}

// Reads the context sources of a thread: its status lines, with those of the Google accounts, then the
// skills it has, then memory and the week's count of moments.
export function makeContextReader(needs: ContextReaderNeeds): AgentOptions<never>['readContext'] {
  const status = { nowMs: needs.nowMs, ownerName: needs.ownerName };

  const makeMemory = (access: Pick<ContextAccess, 'recall' | 'hearsNews'>): ContextSource =>
    makeMemoryContext({
      includesThread: () => true,
      includesNews: () => access.hearsNews,
      canRecall: access.recall,
      relatedAfter: [
        'reminders.set',
        'conversation.create',
        'coding.start',
        'skills.write',
        'skills.edit',
      ],
      conversationThreadID: CONVERSATION_THREAD_ID,
      nowMs: needs.nowMs,
      newID: needs.newID,
      ownerName: needs.ownerName,
    });

  const warnOfKey = makeModelsContext({ ownerName: needs.ownerName });

  return async (wired, _feature, threadID) => {
    const access = await needs.readAccess(wired, threadID);

    if (access === null) {
      return [];
    }

    const weekLine = access.moments
      ? await needs.readWeekLine(wired, { id: access.actorID })
      : null;

    return [
      makeStatusContext({ ...status, version: NIXIE_VERSION }),
      ...(access.modelStatus ? [warnOfKey] : []),
      ...(access.connectionStatus ? [needs.googleStatus] : []),
      ...(access.skills ? [needs.readSkills] : []),
      ...(access.memory ? [makeMemory(access)] : []),
      ...(weekLine === null ? [] : [makeWeekSource(weekLine)]),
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
