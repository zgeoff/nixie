import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { CONTEXT_IMPORTED_KIND, POSTED_KIND, RECEIVED_KIND } from '../constants.ts';
import type { ConversationKit, ConversationTables } from '../types.ts';

// Writes conversation's tables from the envelope alone, so they hold no words, and so a rebuild,
// which calls forget for an erased event in place of apply then forget, gives the same rows.
export function buildMessagesProjection(kit: ConversationKit): Projection<ConversationTables> {
  return kit.projection({
    name: 'messages',
    version: '6',
    kinds: [POSTED_KIND, RECEIVED_KIND, CONTEXT_IMPORTED_KIND],
    reset: async (db) => {
      await db.deleteFrom('conversation_posts').execute();
      await db.deleteFrom('conversation_deliveries').execute();
      await db.deleteFrom('conversation_sources').execute();
      await db.deleteFrom('conversation_messages').execute();
    },
    apply: (db, event) => writeEvent(db, event, false),
    forget: (db, event) => writeEvent(db, event, true),
  });
}

type Db = Transaction<ConversationTables>;

async function writeEvent(db: Db, event: EventEnvelope, forgotten: boolean): Promise<void> {
  if (event.kind === CONTEXT_IMPORTED_KIND) {
    return;
  }

  const author = readAuthor(event);

  await db
    .insertInto('conversation_messages')
    .values({
      message_id: event.subject.id,
      event_id: event.eventID,
      seq: event.seq,
      at_ms: event.atMs,
      author_kind: author.kind,
      author: author.name,
      short_id: event.shortID,
      forgotten: forgotten ? 1 : 0,
    })
    .onConflict((conflict) =>
      conflict
        .column('message_id')
        .doUpdateSet((update) => ({ forgotten: update.ref('excluded.forgotten') })),
    )
    .execute();

  for (const reference of event.references) {
    if (reference.role === 'copies') {
      await db
        .insertInto('conversation_sources')
        .values({
          message_id: event.subject.id,
          source_type: reference.target.type,
          source_id: reference.target.id,
        })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    }
  }

  if (author.kind === 'actor' && author.keyDigest !== null) {
    await db
      .insertInto('conversation_posts')
      .values({ actor_id: author.name, key_digest: author.keyDigest, message_id: event.subject.id })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }

  if (author.kind === 'sender') {
    await db
      .insertInto('conversation_deliveries')
      .values({ sender: author.name, key_digest: author.keyDigest, message_id: event.subject.id })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}

type Author =
  | { readonly kind: 'actor'; readonly name: string; readonly keyDigest: string | null }
  | { readonly kind: 'sender'; readonly name: string; readonly keyDigest: string };

function readAuthor(event: EventEnvelope): Author {
  if (event.kind === POSTED_KIND) {
    const postKey = event.clear['keyDigest'];

    return {
      kind: 'actor',
      name: event.actorID,
      keyDigest: typeof postKey === 'string' ? postKey : null,
    };
  }

  const sender = event.clear['sender'];
  const keyDigest = event.clear['keyDigest'];

  if (typeof sender !== 'string' || typeof keyDigest !== 'string') {
    throw new TypeError(`${event.kind} ${event.eventID} has no sender or key digest`);
  }

  return { kind: 'sender', name: sender, keyDigest };
}
