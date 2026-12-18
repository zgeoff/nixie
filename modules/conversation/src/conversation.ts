import { CONVERSATION_THREAD_ID } from './constants.ts';
import { defineConversationKit } from './define-conversation-kit.ts';
import { buildConversationThread } from './inbox/build-conversation-thread.ts';
import { buildConversationUses, buildHomeThread } from './inbox/build-conversation-uses.ts';
import { pickNoticeThread } from './inbox/pick-notice-thread.ts';
import { readLastMessageAtMs } from './inbox/read-last-message-at-ms.ts';
import { receiveMessage } from './inbox/receive-message.ts';
import { buildMessagesProjection } from './messages/build-messages-projection.ts';
import type { PageQuery } from './messages/read-message-page.ts';
import { readMessagePage } from './messages/read-message-page.ts';
import { buildForgetMessage } from './operations/build-forget-message.ts';
import { buildPostMessage } from './operations/build-post-message.ts';
import { buildReadMessages } from './operations/build-read-messages.ts';
import type { Conversation, ConversationKit, ConversationOptions, ReceivedItem } from './types.ts';

const HOME_CHECK_MS = 24 * 60 * 60 * 1000;

export function conversation(config: ConversationOptions = {}): Conversation {
  const running = config.running;
  const uses = running === undefined ? null : buildConversationUses(running);
  const kit: ConversationKit = defineConversationKit(uses ?? {});
  const home = uses === null || running === undefined ? null : buildHomeThread(uses, running);

  const receive = kit.port(async (tx, sender: string, item: ReceivedItem) => {
    const received = await receiveMessage(tx, sender, item);

    await home?.hear(tx, sender, item, received);

    return received;
  });

  const readPage = kit.readPort((tx, query: PageQuery, leftOutSenders: readonly string[]) =>
    readMessagePage(tx, query, leftOutSenders),
  );

  const feature = kit.feature({
    operations: {
      'conversation.post': buildPostMessage(
        kit,
        config.readSessionLabel ?? null,
        home?.told ?? null,
      ),
      'conversation.read': buildReadMessages(kit, config.threadOnlySenders ?? []),
      'conversation.forget': buildForgetMessage(kit),
    },
    projections: [buildMessagesProjection(kit)],

    // The thread is there from the first start, so a late result or a notice always finds it.
    workers:
      home === null
        ? []
        : [
            kit.worker({
              name: 'home',
              everyMs: HOME_CHECK_MS,
              runsWhileHeld: true,
              work: (context) => context.write((tx) => home.open(tx)),
            }),
          ],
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
