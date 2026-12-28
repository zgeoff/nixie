import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import type { ConversationInbox } from '../thread/types.ts';
import type { TestConversationOptions } from './create-test-conversation.ts';
import { pickDoneValue } from './pick-done-value.ts';
import { startTalkHost } from './start-talk-host.ts';

const THREAD_OPERATIONS = [
  'conversation.create',
  'conversation.send',
  'conversation.history',
  'conversation.find',
  'conversation.stop-check',
  'conversation.change-model',
];

// A talk host whose model may work in threads. Each inbox's prompt names its kind, and the original
// inbox's says main, so a test gives the chat and the work beside it answers of their own.
export async function startThreadHost(
  options: Pick<
    TestConversationOptions,
    | 'checkModel'
    | 'findToolOperations'
    | 'idleWake'
    | 'readAgentID'
    | 'readPersona'
    | 'renderBlindSystem'
  > & { readonly removed?: ReadonlySet<string> } = {},
) {
  // Each inbox that a prompt was rendered for, oldest first.
  const inboxes: ConversationInbox[] = [];

  const talk = await startTalkHost({
    ...options,
    operations: THREAD_OPERATIONS,
    renderSystem: (_wired, inbox) => {
      inboxes.push(inbox);

      const name = inbox.inboxID === CONVERSATION_THREAD_ID ? 'main' : inbox.kind;

      return Promise.resolve(`You are in the ${name}.`);
    },
  });

  const scriptFor = (prompt: string, replies: readonly ScriptedReply[]) => {
    talk.script(
      ...replies.map((reply) => ({
        ...reply,
        when: (request: Parameters<NonNullable<ScriptedReply['when']>>[0]) =>
          JSON.stringify(request).includes(prompt) && (reply.when?.(request) ?? true),
      })),
    );
  };

  return {
    ...talk,
    inboxes,
    scriptMain: (...replies: readonly ScriptedReply[]) => {
      scriptFor('You are in the main', replies);
    },
    scriptCheck: (...replies: readonly ScriptedReply[]) => {
      scriptFor('You are in the check', replies);
    },
    scriptChat: (...replies: readonly ScriptedReply[]) => {
      scriptFor('You are in the chat', replies);
    },

    // A check that the user starts, which returns to nobody.
    createThread: async (message: string) => {
      const created = await talk.you().act('conversation.create', { message });

      return pickDoneValue(created);
    },
    send: async (threadID: string, message: string) => {
      const sent = await talk.you().act('conversation.send', { threadID, message });

      return pickDoneValue(sent).messageID;
    },
    readThread: async (threadID: string) => {
      const read = await talk.you().act('conversation.history', { threadID });

      const page = pickDoneValue(read);

      if (!('items' in page)) {
        throw new Error('expected a page');
      }

      return page;
    },
    readThreads: async () => {
      const found = await talk.you().act('conversation.find', {});

      return pickDoneValue(found).items;
    },
  };
}
