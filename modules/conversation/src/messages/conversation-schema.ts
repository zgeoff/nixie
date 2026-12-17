import type { Schema } from '@heynixie/core';

// The tables hold no words. A message's text stays sealed in its event, and conversation.read
// opens it from there.
export const conversationSchema: Schema = {
  owner: 'conversation',
  revisions: [
    {
      name: 'create-messages',
      statements: [
        `CREATE TABLE conversation_messages (
          message_id TEXT PRIMARY KEY,
          event_id TEXT NOT NULL UNIQUE,
          seq INTEGER NOT NULL UNIQUE,
          at_ms INTEGER NOT NULL,
          author_kind TEXT NOT NULL CHECK (author_kind IN ('actor', 'sender')),
          author TEXT NOT NULL,
          forgotten INTEGER NOT NULL CHECK (forgotten IN (0, 1))
        ) STRICT`,

        // The records a received message copies, from its event's copies references.
        `CREATE TABLE conversation_sources (
          message_id TEXT NOT NULL,
          source_type TEXT NOT NULL,
          source_id TEXT NOT NULL,
          PRIMARY KEY (message_id, source_type, source_id)
        ) STRICT`,

        // Kept when a message is forgotten, so a sender's retry still gets its first receipt. The
        // key is a keyed fingerprint, so nobody without the key ring can test a guessed key against it.
        `CREATE TABLE conversation_deliveries (
          sender TEXT NOT NULL,
          key_digest TEXT NOT NULL,
          message_id TEXT NOT NULL,
          PRIMARY KEY (sender, key_digest)
        ) STRICT`,
      ],
    },
    {
      name: 'add-imported-copies',
      statements: [
        // The context an imported message belongs to, or null.
        'ALTER TABLE conversation_messages ADD COLUMN context_id TEXT',

        // The history events an imported message or context holds a copy of, which forgetting the
        // message erases. Only imported events write rows here.
        `CREATE TABLE conversation_copies (
          holder_type TEXT NOT NULL CHECK (holder_type IN ('message', 'context')),
          holder_id TEXT NOT NULL,
          copied_from TEXT NOT NULL,
          PRIMARY KEY (holder_type, holder_id, copied_from)
        ) STRICT`,
      ],
    },
    {
      name: 'add-keyed-posts',
      statements: [
        // Kept when a message is forgotten, so a retry of the same key still posts nothing. The key
        // is a keyed fingerprint of a name the author chose, never words.
        `CREATE TABLE conversation_posts (
          actor_id TEXT NOT NULL,
          key_digest TEXT NOT NULL,
          message_id TEXT NOT NULL,
          PRIMARY KEY (actor_id, key_digest)
        ) STRICT`,
      ],
    },
  ],
};
