import type { JsonValue, WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { Delivered, Delivery, Sender, ThreadsScope } from '../types.ts';

export interface DeliveryRequest {
  readonly threadID: string;

  // The feature that delivers, which the service knows from the use and no feature can claim.
  readonly sender: string;

  // <feature>.<name>.
  readonly type: string;
  readonly delivery: Delivery<JsonValue>;

  // The action whose late result the message quotes, so the message expires with it.
  readonly actionID?: string;

  // Keeps the message from the thread until the step that acted says it waits, or the step ends.
  readonly isHeld?: boolean;
}

// What the distribution and the installed types decide about messages.
export interface DeliveryFacts {
  // The one actor whose words are the user's.
  readonly userID: string;

  // Whether only the user's own view shows messages of a type.
  readonly isForUser: (type: string) => boolean;
}

// Writes one message on a thread, in the sender's transaction. A repeat of a key delivers nothing
// new, and a thread that has ended takes nothing.
export async function writeDelivery(
  tx: WriteTx<ThreadsScope>,
  facts: DeliveryFacts,
  request: DeliveryRequest,
): Promise<Delivered> {
  const thread = await readThreadRow(tx, request.threadID);

  if (thread === null) {
    return { kind: 'unknown' };
  }

  const delivery = request.delivery;

  // A sender may make its key from the words it sends, which a forget must be able to erase.
  const keyDigest = tx.fingerprint(delivery.key);

  const repeat = await tx.db
    .selectFrom('threads_messages')
    .select(['message_id', 'wakes'])
    .where('thread_id', '=', request.threadID)
    .where('sender', '=', request.sender)
    .where('sender_key', '=', keyDigest)
    .executeTakeFirst();

  if (repeat !== undefined) {
    return {
      kind: 'accepted',
      messageID: repeat.message_id,
      wakes: repeat.wakes === 1,
      isRepeat: true,
    };
  }

  if (thread.state === 'ended') {
    return { kind: 'ended' };
  }

  if (delivery.answers !== undefined) {
    await refuseStrayAnswer(tx, request.threadID, delivery.answers);
  }

  const isForUser = facts.isForUser(request.type);
  const wakes = delivery.wake !== false && !isForUser;
  const message = tx.newSubject(MESSAGE_SUBJECT_TYPE);

  await tx.append({
    kind: THREAD_KINDS.delivered,
    subject: message,
    references: [
      ...delivery.copies.map((target) => ({ role: 'copies', target })),
      ...(request.actionID === undefined
        ? []
        : [{ role: 'quotes', target: { type: 'kernel.action', id: request.actionID } }]),
    ],
    clear: {
      threadID: request.threadID,
      type: request.type,
      sender: request.sender,
      keyDigest,
      from: { ...toStoredFrom(request, facts.userID) },
      wakes,
      wakesAtMs: typeof delivery.wake === 'object' ? delivery.wake.atMs : 0,
      asks: delivery.asks === true,
      answers: delivery.answers ?? null,
      actionID: request.actionID ?? null,
      isHeld: request.isHeld === true,
      isForUser,
    },
    payload: { value: delivery.value },
  });

  return { kind: 'accepted', messageID: message.id, wakes };
}

// An answer closes the question it names, so it must go to the thread that asked it.
async function refuseStrayAnswer(
  tx: WriteTx<ThreadsScope>,
  threadID: string,
  questionID: string,
): Promise<void> {
  const question = await tx.db
    .selectFrom('threads_messages')
    .select('message_id')
    .where('message_id', '=', questionID)
    .where('asks', '=', 1)
    .where('from_kind', '=', 'thread')
    .where('from_id', '=', threadID)
    .executeTakeFirst();

  if (question === undefined) {
    throw new Error(
      `the message ${questionID} is no question, or one which ${threadID} never asked`,
    );
  }
}

interface StoredFrom {
  readonly kind: Sender['kind'];
  readonly id: string;
  readonly actionID: string | null;
}

function toStoredFrom(request: DeliveryRequest, userID: string): StoredFrom {
  const from = request.delivery.from;

  if (from === undefined) {
    return { kind: 'feature', id: request.sender, actionID: null };
  }

  if ('thread' in from) {
    return { kind: 'thread', id: from.thread, actionID: null };
  }

  const actorID = from.action.actor.id;

  return { kind: actorID === userID ? 'user' : 'actor', id: actorID, actionID: from.action.id };
}
