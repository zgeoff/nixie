import type { JsonValue, WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, THREADS_SERVICE, THREAD_KINDS } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import { pickLowestWakesInRow } from '../steps/pick-lowest-wakes-in-row.ts';
import type { Delivered, Delivery, Sender, ThreadsScope } from '../types.ts';

export interface DeliveryRequest {
  readonly threadID: string;

  // The feature that delivers, which the service knows from the use and no feature can claim.
  readonly sender: string;

  // <feature>.<name>.
  readonly type: string;
  readonly delivery: Delivery<JsonValue>;

  // Set for the service's own notice of the wake limit, which carries the count on.
  readonly wakesInRow?: number;

  // The action whose late result the message quotes, so the message expires with it.
  readonly actionID?: string;

  // Keeps the message from the thread until the step that acted says it waits, or the step ends.
  readonly isHeld?: boolean;
}

export interface WakeLimit {
  readonly times: number;
  readonly tells: string;
}

// What the distribution and the installed types decide about messages.
export interface DeliveryFacts {
  // The one actor whose words are the user's.
  readonly userID: string;

  // Whether only the user's own view shows messages of a type.
  readonly isForUser: (type: string) => boolean;

  // How many wakes in a row threads may give each other, and the thread told when they pass it.
  readonly wakeLimit: WakeLimit;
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

  const wakesInRow = await readWakesInRow(tx, request);

  const isPastLimit = wakesInRow > facts.wakeLimit.times;
  const isForUser = facts.isForUser(request.type);
  const wakes = delivery.wake !== false && !isPastLimit && !isForUser;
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
      wakesInRow,
      actionID: request.actionID ?? null,
      isHeld: request.isHeld === true,
      isForUser,
    },
    payload: { value: delivery.value },
  });

  // The thread told of the limit wrote this itself, so it knows already.
  const isTold =
    delivery.from !== undefined &&
    'thread' in delivery.from &&
    delivery.from.thread === facts.wakeLimit.tells;

  if (delivery.wake !== false && isPastLimit && !isForUser && !isTold) {
    await writeWakeLimitReached(tx, facts, request);
  }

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

// One more than the count of what woke the sending thread's step, before the step takes it too.
// Anyone else, such as the user, a timer or a feature, starts a new count.
async function readWakesInRow(
  tx: WriteTx<ThreadsScope>,
  request: DeliveryRequest,
): Promise<number> {
  if (request.wakesInRow !== undefined) {
    return request.wakesInRow;
  }

  const from = request.delivery.from;

  const sender =
    from !== undefined && 'thread' in from ? await readThreadRow(tx, from.thread) : null;

  if (sender === null) {
    return 0;
  }

  const due = await tx.db
    .selectFrom('threads_messages')
    .select(['wakes', 'wakes_in_row'])
    .where('thread_id', '=', sender.thread_id)
    .where('state', '=', 'unread')
    .where('wakes', '=', 1)
    .where('wakes_at_ms', '<=', tx.nowMs)
    .execute();

  // A step that took something answers the count its take kept. One that took nothing yet answers
  // what is due, and with nothing due it carries the last count on.
  const answered = sender.is_stepping === 1 ? null : pickLowestWakesInRow(null, due);

  return (answered ?? sender.wakes_in_row) + 1;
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

// Told once for each step of the sender that passes the limit. The notice carries the count on, so
// the thread it wakes can't start the same stretch again.
async function writeWakeLimitReached(
  tx: WriteTx<ThreadsScope>,
  facts: DeliveryFacts,
  request: DeliveryRequest,
): Promise<void> {
  const from = toStoredFrom(request, facts.userID).id;

  const acted = await tx.db
    .selectFrom('threads_messages')
    .select((eb) => eb.fn.max('seq').as('seq'))
    .where('thread_id', '=', from)
    .where('state', '=', 'taken')
    .executeTakeFirst();

  await writeDelivery(tx, facts, {
    threadID: facts.wakeLimit.tells,
    sender: THREADS_SERVICE,
    type: 'threads.wakeLimitReached',
    wakesInRow: facts.wakeLimit.times,
    delivery: {
      key: `wake-limit:${from}:${request.threadID}:${String(acted?.seq ?? 0)}`,
      value: { from, to: request.threadID, times: facts.wakeLimit.times },
      copies: [],
      wake: true,
    },
  });
}
