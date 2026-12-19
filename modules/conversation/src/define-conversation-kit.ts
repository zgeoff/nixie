import { defineFeature } from '@heynixie/kernel';
import { MESSAGE_SHORT_ID_PREFIX } from './constants.ts';
import { CONVERSATION_MIGRATIONS } from './messages/conversation-migrations.ts';
import type { ConversationKit, ConversationTables } from './types.ts';

// A kit binds to one running host, so each conversation() makes its own.
export function defineConversationKit(): ConversationKit {
  return defineFeature<ConversationTables>()({
    name: 'conversation',
    subjects: {
      message: { shortIDPrefix: MESSAGE_SHORT_ID_PREFIX },
      context: { shortIDPrefix: 'ctx' },
    },
    migrations: CONVERSATION_MIGRATIONS,
  });
}
