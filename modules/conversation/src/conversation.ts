import { CONVERSATION_THREAD_ID } from './constants.ts';
import { defineConversationKit } from './define-conversation-kit.ts';
import { buildConversationThread } from './inbox/build-conversation-thread.ts';
import { pickNoticeThread } from './inbox/pick-notice-thread.ts';
import { readLastMessageAtMs } from './inbox/read-last-message-at-ms.ts';
import { receiveMessage } from './inbox/receive-message.ts';
import { buildMessagesProjection } from './messages/build-messages-projection.ts';
import type { PageQuery } from './messages/read-message-page.ts';
import { readMessagePage } from './messages/read-message-page.ts';
import { buildForgetMessage } from './operations/build-forget-message.ts';
import { buildPostMessage } from './operations/build-post-message.ts';
import { buildReadMessages } from './operations/build-read-messages.ts';
import type { Conversation, ConversationOptions, ReceivedItem } from './types.ts';

export function conversation(config: ConversationOptions = {}): Conversation {
  const kit = defineConversationKit();

  const receive = kit.port((tx, sender: string, item: ReceivedItem) =>
    receiveMessage(tx, sender, item, config.giveFiles ?? null),
  );

  const readPage = kit.readPort((tx, query: PageQuery, leftOutSenders: readonly string[]) =>
    readMessagePage(tx, query, leftOutSenders),
  );

  const feature = kit.feature({
    operations: {
      'conversation.post': buildPostMessage(kit, config.giveFiles ?? null),
      'conversation.read': buildReadMessages(kit, config.threadOnlySenders ?? []),
      'conversation.forget': buildForgetMessage(kit),
    },
    projections: [buildMessagesProjection(kit)],
  });

  return {
    feature,
    deliverFrom(sender) {
      refuseBlankSender(sender);

      return (wired, item) => receive(wired, sender, item);
    },
    threadInbox(sender) {
      refuseBlankSender(sender);

      return {
        owns: (threadID) => threadID === CONVERSATION_THREAD_ID,
        deliver: (wired, _threadID, item) => receive(wired, sender, item),
      };
    },
    resolveNoticeThread: kit.readPort((_tx, notice) =>
      Promise.resolve(pickNoticeThread(notice.cause)),
    ),
    readLastMessageAtMs: kit.readPort((tx, actorID: string) => readLastMessageAtMs(tx, actorID)),
    thread: (capability, options = {}) =>
      buildConversationThread(capability, { receive, readPage }, options),
  };
}

function refuseBlankSender(sender: string): void {
  if (sender.trim() === '') {
    throw new Error('a delivery port needs the name of the sender it posts as');
  }
}
