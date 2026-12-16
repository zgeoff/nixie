import type { WriteTx } from '@heynixie/core';
import { operation } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { MESSAGE_SUBJECT_TYPE, POSTED_KIND } from './constants.ts';
import type { PostInput, Posted, PostedOpen } from './types.ts';

// With a key, a repeat from the same actor posts nothing and answers the first message, even after
// a restart or a forget. The key is kept only as a keyed fingerprint.
export const postMessage = operation<PostInput, Posted>({
  parse(input) {
    if (
      typeof input !== 'object' ||
      input === null ||
      !('text' in input) ||
      typeof input.text !== 'string' ||
      input.text.trim() === ''
    ) {
      return { kind: 'invalid', issue: 'set text to the words of the message' };
    }

    const key = 'key' in input ? input.key : undefined;

    if (key !== undefined && (typeof key !== 'string' || key === '')) {
      return {
        kind: 'invalid',
        issue: 'set key to a string that names this one message, or leave it out',
      };
    }

    return {
      kind: 'valid',
      input: key === undefined ? { text: input.text } : { text: input.text, key },
    };
  },
  run(tx, input) {
    if (input.key === undefined) {
      return { messageID: appendPosted(tx, input.text, null) };
    }

    const keyDigest = tx.fingerprint(input.key);
    const first = findKeyedPost(tx, keyDigest);

    if (first === null) {
      return { messageID: appendPosted(tx, input.text, keyDigest) };
    }

    return { messageID: first.messageID, repeat: readRepeat(tx, first.eventID, input.text) };
  },
});

function appendPosted(tx: WriteTx, text: string, keyDigest: string | null): string {
  const messageID = tx.newID();
  const open: PostedOpen | null = keyDigest === null ? null : { keyDigest };

  tx.append({
    kind: POSTED_KIND,
    subject: { type: MESSAGE_SUBJECT_TYPE, id: messageID },
    payload: { text },
    ...(open === null ? {} : { open: { ...open } }),
  });

  return messageID;
}

function findKeyedPost(
  tx: WriteTx,
  keyDigest: string,
): { readonly messageID: string; readonly eventID: string } | null {
  const row = tx.get(
    `SELECT p.message_id, m.event_id FROM conversation_posts p
     JOIN conversation_messages m ON m.message_id = p.message_id
     WHERE p.actor_id = ? AND p.key_digest = ?`,
    tx.actor.actorID,
    keyDigest,
  );

  if (row === undefined) {
    return null;
  }

  const messageID = row['message_id'];
  const eventID = row['event_id'];

  invariant(
    typeof messageID === 'string' && typeof eventID === 'string',
    'conversation_posts.message_id and conversation_messages.event_id are TEXT',
  );

  return { messageID, eventID };
}

// A forgotten first message can't be compared, so its repeat counts as the same text.
function readRepeat(tx: WriteTx, eventID: string, text: string): 'same-text' | 'other-text' {
  const opened = tx.readPayload(eventID);

  return opened.kind === 'present' && opened.payload['text'] !== text ? 'other-text' : 'same-text';
}
