import { field } from '@heynixie/kernel';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { schemas } from './schemas.ts';
import type { OrdinaryMessage } from './types.ts';

interface InboxReference {
  readonly reference: SubjectRef;
  readonly inboxID: string;
}

interface InboxMessage {
  readonly messageID: string;
  readonly inboxID: string;
}

interface PeerWords {
  readonly agentID: string;
  readonly agentName: string | null;
  readonly originThreadID: string | null;
  readonly text: string;
}

export function createInboxMessageTypes(
  read: (wired: WiredRead, input: InboxMessage) => Promise<OrdinaryMessage | null>,
) {
  const userWords = schemas.messageWords.extend({ text: field.ownerText() });

  const agentWords = schemas.messageWords.extend({
    text: field.modelText(),
    agentID: field.modelText(),
    agentName: field.modelText().nullable(),
    originThreadID: field.modelText().nullable(),
  });

  const dueWords = schemas.messageWords.extend({ text: field.modelText() });

  // A feature's report can repeat what a model or anyone near a microphone said.
  const featureWords = schemas.messageWords.extend({ text: field.outsideText() });

  const userOptions = {
    value: userWords,
    hasWords: true,
    pickShownAs: () => 'owner',
    readValue: async (wired: WiredRead, query: InboxReference) => {
      const post = await readInboxPost(wired, query, read);

      return post?.words ?? null;
    },
  } as const;

  const peerOptions = {
    value: agentWords,
    hasWords: true,
    pickShownAs: () => 'agent-message',
    formatWords: (shown: PeerWords) => {
      const agent =
        shown.agentName === null ? shown.agentID : `${shown.agentName} (${shown.agentID})`;

      return shown.originThreadID === null
        ? `From agent ${agent}\n${shown.text}`
        : `From agent ${agent} in thread ${shown.originThreadID}\n${shown.text}`;
    },
    readValue: async (wired: WiredRead, query: InboxReference) => {
      const post = await readInboxPost(wired, query, read);

      return post?.author.kind === 'agent' && post.words !== null
        ? {
            ...post.words,
            agentID: post.author.agentID,
            agentName: post.replyAuthor?.name ?? null,
            originThreadID: post.originThreadID,
          }
        : null;
    },
  } as const;

  const dueOptions = {
    value: dueWords,
    hasWords: true,
    pickShownAs: () => 'reminder',
    readValue: userOptions.readValue,
  } as const;

  return {
    'inbox-user': threads.messages.type(userOptions),
    'inbox-agent': threads.messages.type(peerOptions),
    'inbox-reminder': threads.messages.type(dueOptions),
    'inbox-trigger': threads.messages.type({
      ...dueOptions,
      pickShownAs: () => 'trigger',
    }),
    'inbox-feature': threads.messages.type({
      value: featureWords,
      hasWords: true,
      readValue: userOptions.readValue,
    }),
    'inbox-imported-brief': threads.messages.type({
      ...dueOptions,
      isForThread: true,
      pickShownAs: () => 'trigger-brief',
    }),
  };
}

function readInboxPost(
  wired: WiredRead,
  query: InboxReference,
  read: Parameters<typeof createInboxMessageTypes>[0],
) {
  if (
    query.reference.type !== 'conversation.message' &&
    query.reference.type !== 'threads.message'
  ) {
    return Promise.resolve(null);
  }

  return read(wired, { messageID: query.reference.id, inboxID: query.inboxID });
}
