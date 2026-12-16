import type { EventEnvelope, Projection, Sql } from '@heynixie/core';
import { POSTED_KIND, RECEIVED_KIND } from '../constants.ts';

// Writes conversation's tables from the envelope alone, so they hold no words, and so a rebuild,
// which calls forget for an erased event in place of apply then forget, gives the same rows.
export const messagesProjection: Projection = {
  owner: 'conversation',
  name: 'messages',
  version: '2',
  kinds: [POSTED_KIND, RECEIVED_KIND],
  reset(sql) {
    sql.run('DELETE FROM conversation_deliveries');
    sql.run('DELETE FROM conversation_sources');
    sql.run('DELETE FROM conversation_messages');
  },
  apply(sql, event) {
    writeMessage(sql, event, false);
  },
  forget(sql, event) {
    writeMessage(sql, event, true);
  },
};

function writeMessage(sql: Sql, event: EventEnvelope, forgotten: boolean): void {
  const author = readAuthor(event);
  const forgottenFlag = forgotten ? 1 : 0;

  sql.run(
    `INSERT INTO conversation_messages (message_id, event_id, seq, at_ms, author_kind, author, forgotten)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (message_id) DO UPDATE SET forgotten = excluded.forgotten`,
    event.subject.id,
    event.eventID,
    event.seq,
    event.atMs,
    author.kind,
    author.name,
    forgottenFlag,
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
  | { readonly kind: 'actor'; readonly name: string }
  | { readonly kind: 'sender'; readonly name: string; readonly keyDigest: string };

function readAuthor(event: EventEnvelope): Author {
  if (event.kind === POSTED_KIND) {
    return { kind: 'actor', name: event.actorID };
  }

  const sender = event.open?.['sender'];
  const keyDigest = event.open?.['keyDigest'];

  if (typeof sender !== 'string' || typeof keyDigest !== 'string') {
    throw new TypeError(`${event.kind} ${event.eventID} has no sender or key digest`);
  }

  return { kind: 'sender', name: sender, keyDigest };
}
