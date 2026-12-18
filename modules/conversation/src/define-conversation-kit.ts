import { defineFeature } from '@heynixie/kernel';
import type { FeatureKit, NamedUses } from '@heynixie/kernel';
import { MESSAGE_SHORT_ID_PREFIX } from './constants.ts';
import { CONVERSATION_MIGRATIONS } from './messages/conversation-migrations.ts';
import type { ConversationScope, ConversationTables } from './types.ts';

// A kit binds to one running host, so each conversation() makes its own.
export function defineConversationKit<
  Uses extends NamedUses<ConversationScope> = Record<never, never>,
>(uses?: Uses): FeatureKit<ConversationScope, Uses> {
  return defineFeature<ConversationTables>()({
    name: 'conversation',
    subjects: {
      message: { shortIDPrefix: MESSAGE_SHORT_ID_PREFIX },
      context: { shortIDPrefix: 'x' },
    },
    migrations: CONVERSATION_MIGRATIONS,
    ...(uses === undefined ? {} : { uses }),
  });
}
