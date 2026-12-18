import { defineFeature } from '@heynixie/kernel';
import { CONTEXT_IMPORTED_KIND, CONVERSATION_THREAD_ID } from './constants.ts';
import { buildHomeUses, openHome } from './home/build-home-uses.ts';
import { buildForgetMessage } from './operations/build-forget-message.ts';
import { buildPostMessage } from './operations/build-post-message.ts';
import { buildReadMessages } from './operations/build-read-messages.ts';
import type { Conversation, ConversationOptions } from './types.ts';

const HOME_CHECK_MS = 24 * 60 * 60 * 1000;

// The conversation: one thread that a model runs, and what the user posts, reads and forgets on it.
// Each call builds its own kit, so every host installs a fresh one.
export function conversation(options: ConversationOptions): Conversation {
  const kit = defineFeature<object>()({
    name: 'conversation',
    subjects: { context: { shortIDPrefix: 'x' } },
    migrations: [],
    uses: buildHomeUses(options),
  });

  const uses = kit.uses;

  const feature = kit.feature({
    operations: {
      'conversation.post': kit.operation(buildPostMessage(uses, options.readSessionLabel ?? null)),
      'conversation.read': kit.operation(buildReadMessages(uses)),
      'conversation.forget': kit.operation(buildForgetMessage(uses)),
    },

    // Only an import writes a context, and no read needs a row for one.
    projections: [
      kit.projection({
        name: 'contexts',
        version: '1',
        kinds: [CONTEXT_IMPORTED_KIND],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],

    // The thread is there from the first start, so a late result or a notice always finds it.
    workers: [
      kit.worker({
        name: 'home',
        everyMs: HOME_CHECK_MS,
        runsWhileHeld: true,
        work: (context) => context.write((tx) => openHome(tx, uses)),
      }),
    ],
  });

  return {
    feature,
    readLastUserMessageAtMs: kit.readPort(async (tx) => {
      const [newest] = await uses.home.readRecord(tx.wired, CONVERSATION_THREAD_ID, {
        isNewest: true,
        isFromUser: true,
        limit: 1,
      });

      return newest?.atMs ?? null;
    }),
  };
}
