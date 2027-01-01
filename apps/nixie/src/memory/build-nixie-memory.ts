import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { createConversation } from '@heynixie/conversation';
import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import { memory } from '@heynixie/memory';
import type { MemoryOptions } from '@heynixie/memory';
import type { ReadLinksTo as ReadMomentsOf } from '@heynixie/moments';
import type { CountLinksTo, ReadLinksTo } from '@heynixie/notebook';
import { findAskingThread } from '@heynixie/threads';
import type { RecordedMessage, ThreadsService } from '@heynixie/threads';
import { match } from 'ts-pattern';
import type { NixieMemorySettings } from '../start/types.ts';
import type { ReadCallParent } from '../types.ts';
import { isFromUser } from './is-from-user.ts';
import { probeOwnTurn } from './probe-own-turn.ts';
import type { OwnTurnReads } from './probe-own-turn.ts';

export interface NixieMemoryNeeds
  extends
    Pick<
      MemoryOptions,
      | 'agents'
      | 'isOwner'
      | 'ownerName'
      | 'readAgentName'
      | 'readIsHidden'
      | 'describeRecord'
      | 'readThreadModel'
      | 'readTranscript'
      | 'scrubText'
    >,
    OwnTurnReads {
  readonly readRecord: ThreadsService['readRecord'];
  readonly ordinary: ReturnType<typeof createConversation>['ordinary'];
  readonly readLinksTo: ReadLinksTo;
  readonly countLinksTo: CountLinksTo;
  readonly readMomentsOf: ReadMomentsOf;
  readonly settings: NixieMemorySettings;

  readonly readCallParent: ReadCallParent;

  // Whether this inbox belongs to an ordinary thread.
  readonly readOrdinaryOwnNotes: (wired: WiredRead, threadID: string) => Promise<boolean>;
}

// Memory as the standard distribution wires it.
export function buildNixieMemory(needs: NixieMemoryNeeds) {
  return memory({
    ...needs.settings,
    isOwner: needs.isOwner,
    ownerName: needs.ownerName,
    agents: needs.agents,
    readAgentName: needs.readAgentName,
    ...(needs.readIsHidden === undefined ? {} : { readIsHidden: needs.readIsHidden }),
    describeRecord: needs.describeRecord,
    scrubText: needs.scrubText,
    readThreadModel: needs.readThreadModel,
    readTranscript: needs.readTranscript,
    readLinksTo: async (wired, action, items) => {
      const linking = await needs.readLinksTo(wired, action, items);

      return new Map(
        [...linking].map(([itemID, linked]) => [
          itemID,
          {
            ...linked,
            notes: linked.notes.map((link) => ({
              note: { type: 'notebook.note', id: link.noteID },
              title: link.title,
              item: link.item,
              type: link.type,
            })),
          },
        ]),
      );
    },
    countLinksTo: needs.countLinksTo,
    readMomentsOf: async (wired, action, items) => {
      const linking = await needs.readMomentsOf(wired, action, items);

      return new Map(
        [...linking].map(([itemID, linked]) => [
          itemID,
          {
            ...linked,
            moments: linked.moments.map((link) => ({
              moment: { type: 'moments.moment', id: link.momentID },
              title: link.title,
            })),
          },
        ]),
      );
    },
    probeOwnMessage: (wired, action, source) =>
      match(source.type)
        .with('threads.message', async () => {
          const message = await readNearMessage(needs, wired, source.id, action);

          return message !== null && isFromUser(message);
        })
        .with('conversation.message', async () => {
          const inboxID = findAskingThread(action.cause);

          if (inboxID === null) {
            return false;
          }

          // An agent that joined later got an earlier message only once it is shared.
          const message = await needs.ordinary?.readMessage(wired, {
            inboxID,
            messageID: source.id,
          });

          return message?.author.kind === 'user';
        })
        .otherwise(() => Promise.resolve(false)),
    probeOwnTurn: (wired, action) => probeOwnTurn(needs, wired, action),

    // A call has its own notes by the rule for the inbox of its agent.
    readOwnNotesGrant: async (wired, threadID) => {
      const call = await needs.readCallParent(wired, threadID);

      const inboxID = call?.agentInboxID ?? threadID;

      return inboxID === CONVERSATION_THREAD_ID ? true : needs.readOrdinaryOwnNotes(wired, inboxID);
    },
  });
}

// A message has no thread in its ID. Looks in the conversation, then in the thread that asks when it
// is another one.
async function readNearMessage(
  needs: Pick<NixieMemoryNeeds, 'readRecord'>,
  wired: WiredRead,
  messageID: string,
  action: Pick<ActionOrigin, 'cause'>,
): Promise<RecordedMessage | null> {
  const asking = findAskingThread(action.cause);

  const near = new Set([CONVERSATION_THREAD_ID, ...(asking === null ? [] : [asking])]);

  for (const threadID of near) {
    const [message] = await needs.readRecord(wired, threadID, { messageID, limit: 1 });

    if (message !== undefined) {
      return message;
    }
  }

  return null;
}
