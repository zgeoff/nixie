import type { EventEnvelope, Projection, Sql } from '@heynixie/core';
import { CONTEXT_IMPORTED_KIND, POSTED_KIND, RECEIVED_KIND } from '../constants.ts';
import { collectImportedLinks } from './collect-imported-links.ts';

// Writes conversation's tables from the envelope alone, so they hold no words, and so a rebuild,
// which calls forget for an erased event in place of apply then forget, gives the same rows.
export const messagesProjection: Projection = {
  owner: 'conversation',
  name: 'messages',
  version: '4',
  kinds: [POSTED_KIND, RECEIVED_KIND, CONTEXT_IMPORTED_KIND],
  reset(sql) {
    sql.run('DELETE FROM conversation_posts');
    sql.run('DELETE FROM conversation_copies');
    sql.run('DELETE FROM conversation_deliveries');
    sql.run('DELETE FROM conversation_sources');
    sql.run('DELETE FROM conversation_messages');
  },
  apply(sql, event) {
    writeEvent(sql, event, false);
  },
  forget(sql, event) {
    writeEvent(sql, event, true);
  },
};

function writeEvent(sql: Sql, event: EventEnvelope, forgotten: boolean): void {
  const links = collectImportedLinks(event);

  if (event.kind === CONTEXT_IMPORTED_KIND) {
    writeCopies(sql, 'context', event.subject.id, links.copiedFrom);

    return;
  }

  writeMessage(sql, event, forgotten, links.contextID);
  writeCopies(sql, 'message', event.subject.id, links.copiedFrom);
}

function writeCopies(
  sql: Sql,
  holderType: 'message' | 'context',
  holderID: string,
  copiedFrom: readonly string[],
): void {
  for (const eventID of copiedFrom) {
    sql.run(
      'INSERT INTO conversation_copies (holder_type, holder_id, copied_from) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      holderType,
      holderID,
      eventID,
    );
  }
}

function writeMessage(
  sql: Sql,
  event: EventEnvelope,
  forgotten: boolean,
  contextID: string | null,
): void {
  const author = readAuthor(event);
  const forgottenFlag = forgotten ? 1 : 0;

  sql.run(
    `INSERT INTO conversation_messages (message_id, event_id, seq, at_ms, author_kind, author, forgotten, context_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (message_id) DO UPDATE SET forgotten = excluded.forgotten`,
    event.subject.id,
    event.eventID,
    event.seq,
    event.atMs,
    author.kind,
    author.name,
    forgottenFlag,
    contextID,
  );

  for (const reference of event.references) {
    if (reference.role === 'copies') {
      sql.run(
        'INSERT INTO conversation_sources (message_id, source_type, source_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        event.subject.id,
        reference.target.type,
        reference.target.id,
      );
    }
  }

  if (author.kind === 'actor' && author.keyDigest !== null) {
    sql.run(
      'INSERT INTO conversation_posts (actor_id, key_digest, message_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      author.name,
      author.keyDigest,
      event.subject.id,
    );
  }

  if (author.kind === 'sender') {
    sql.run(
      'INSERT INTO conversation_deliveries (sender, key_digest, message_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      author.name,
      author.keyDigest,
      event.subject.id,
    );
  }
}

type Author =
  | { readonly kind: 'actor'; readonly name: string; readonly keyDigest: string | null }
  | { readonly kind: 'sender'; readonly name: string; readonly keyDigest: string };

function readAuthor(event: EventEnvelope): Author {
  if (event.kind === POSTED_KIND) {
    const postKey = event.open?.['keyDigest'];

    return {
      kind: 'actor',
      name: event.actorID,
      keyDigest: typeof postKey === 'string' ? postKey : null,
    };
  }

  const sender = event.open?.['sender'];
  const keyDigest = event.open?.['keyDigest'];

  if (typeof sender !== 'string' || typeof keyDigest !== 'string') {
    throw new TypeError(`${event.kind} ${event.eventID} has no sender or key digest`);
  }

  return { kind: 'sender', name: sender, keyDigest };
}
