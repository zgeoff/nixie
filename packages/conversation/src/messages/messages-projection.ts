import type { EventEnvelope, Projection, Sql } from '@heynixie/core';
import { POSTED_KIND, RECEIVED_KIND } from '../constants.ts';
import type { ReceivedOpen } from '../types.ts';

// Writes conversation_messages and conversation_deliveries from conversation's own events. forget
// works from the envelope alone, because a rebuild calls it for an erased event in place of apply
// then forget: either way the message keeps its place, author and time, and loses its text.
export const messagesProjection: Projection = {
  owner: 'conversation',
  name: 'messages',
  version: '1',
  kinds: [POSTED_KIND, RECEIVED_KIND],
  reset(sql) {
    sql.run('DELETE FROM conversation_deliveries');
    sql.run('DELETE FROM conversation_messages');
  },
  apply(sql, event) {
    const text = event.data['text'];

    if (typeof text !== 'string') {
      throw new TypeError(`${event.kind} ${event.eventID} has no text`);
    }

    writeMessage(sql, event, text);
  },
  forget(sql, event) {
    writeMessage(sql, event, null);
  },
};

function writeMessage(sql: Sql, event: EventEnvelope, text: string | null): void {
  const author = readAuthor(event);

  sql.run(
    `INSERT INTO conversation_messages (message_id, seq, at_ms, author_kind, author, text) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (message_id) DO UPDATE SET text = excluded.text`,
    event.subject.id,
    event.seq,
    event.atMs,
    author.kind,
    author.name,
    text,
  );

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
  | ({ readonly kind: 'sender'; readonly name: string } & Pick<ReceivedOpen, 'keyDigest'>);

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
