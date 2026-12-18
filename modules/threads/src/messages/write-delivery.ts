import type { JsonValue, SubjectRef, WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type {
  CollectFileIDs,
  Delivered,
  Delivery,
  FilesRefused,
  GiveFiles,
  GivenFiles,
  Sender,
  ThreadsScope,
} from '../types.ts';

export interface DeliveryRequest {
  readonly threadID: string;

  // The feature that delivers, which the service knows from the use and no feature can claim.
  readonly sender: string;

  // <feature>.<name>.
  readonly type: string;
  readonly delivery: Delivery<JsonValue>;

  // Set for a message of the service's own that carries on an exchange.
  readonly exchange?: number;

  // The action whose late result the message quotes, so the message expires with it.
  readonly actionID?: string;

  // Keeps the message from the thread until the step that acted says it waits, or the run ends.
  readonly isHeld?: boolean;
}

// What the distribution decides about messages.
export interface DeliveryRules {
  // The one actor whose words are the user's.
  readonly userID: string;

  // How many times in a row threads may wake each other.
  readonly limit: number;

  // The thread told when two threads pass the limit.
  readonly tells: string;

  readonly collectFileIDs: CollectFileIDs;

  // Whether only the user's own view shows messages of a type.
  readonly isForUser: (type: string) => boolean;

  // null when the distribution has no files, and then no message may name one.
  readonly giveFiles: GiveFiles | null;
}

// Writes one message on a thread, in the sender's transaction. A repeat of a key delivers nothing
// new, and a thread that has ended takes nothing.
export async function writeDelivery(
  tx: WriteTx<ThreadsScope>,
  deliveryRules: DeliveryRules,
  request: DeliveryRequest,
): Promise<Delivered> {
  const thread = await readThreadRow(tx, request.threadID);

  if (thread === null) {
    return { kind: 'unknown' };
  }

  const delivery = request.delivery;

  const repeat = await tx.db
    .selectFrom('threads_messages')
    .select(['message_id', 'wakes'])
    .where('thread_id', '=', request.threadID)
    .where('sender', '=', request.sender)
    .where('sender_key', '=', delivery.key)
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

  const exchange =
    request.exchange === undefined ? await readNextExchange(tx, delivery) : request.exchange;

  const isPastLimit = exchange > deliveryRules.limit;
  const isForUser = deliveryRules.isForUser(request.type);
  const wakes = delivery.wake !== false && !isPastLimit && !isForUser;
  const message = tx.newSubject(MESSAGE_SUBJECT_TYPE);
  const from = toFrom(request, deliveryRules.userID);

  const refused = await writeGivenFiles(tx, deliveryRules, request, message);

  if (refused !== null) {
    return refused;
  }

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
      key: delivery.key,
      from: { ...from },
      wakes,
      wakesAtMs: typeof delivery.wake === 'object' ? delivery.wake.atMs : 0,
      asks: delivery.asks === true,
      answers: delivery.answers ?? null,
      exchange,
      actionID: request.actionID ?? null,
      isHeld: request.isHeld === true,
      isForUser,
    },
    payload: { value: delivery.value },
  });

  if (delivery.wake !== false && isPastLimit) {
    await writeLimitNotice(tx, deliveryRules, request);
  }

  return { kind: 'accepted', messageID: message.id, wakes };
}

// One more than what the sending thread last acted on, or than what the message answers. Anything
// else, such as a timer or the user, starts a new count.
async function readNextExchange(
  tx: WriteTx<ThreadsScope>,
  delivery: Delivery<JsonValue>,
): Promise<number> {
  const from = delivery.from;

  const sender =
    from !== undefined && 'thread' in from ? await readThreadRow(tx, from.thread) : null;

  const answered =
    delivery.answers === undefined
      ? undefined
      : await tx.db
          .selectFrom('threads_messages')
          .select('exchange')
          .where('message_id', '=', delivery.answers)
          .executeTakeFirst();

  const counts = [sender?.exchange, answered?.exchange].filter((count) => count !== undefined);

  return counts.length === 0 ? 0 : Math.max(...counts) + 1;
}

interface StoredFrom {
  readonly kind: Sender['kind'];
  readonly id: string;
  readonly actionID: string | null;
}

function toFrom(request: DeliveryRequest, userID: string): StoredFrom {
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

// Opens the message's files to the thread, or returns why not.
function writeGivenFiles(
  tx: WriteTx<ThreadsScope>,
  deliveryRules: DeliveryRules,
  request: DeliveryRequest,
  message: SubjectRef,
): Promise<FilesRefused | null> {
  const fileIDs = deliveryRules.collectFileIDs(request.type, request.delivery.value);
  const [first] = fileIDs;

  if (first === undefined) {
    return Promise.resolve(null);
  }

  return deliveryRules.giveFiles === null
    ? Promise.resolve({ kind: 'no-file', fileID: first })
    : deliveryRules.giveFiles(tx.wired, {
        fileIDs,
        threadID: request.threadID,
        message,
        from: toGiver(request),
      });
}

function toGiver(request: DeliveryRequest): GivenFiles['from'] {
  const from = request.delivery.from;

  if (from === undefined) {
    return { kind: 'feature', name: request.sender };
  }

  return 'thread' in from
    ? { kind: 'thread', threadID: from.thread }
    : { kind: 'action', action: from.action };
}

// Told once for each stretch of the sender's work. The notice carries the count on, so the thread it
// wakes can't start the same exchange again.
async function writeLimitNotice(
  tx: WriteTx<ThreadsScope>,
  deliveryRules: DeliveryRules,
  request: DeliveryRequest,
): Promise<void> {
  const from = toFrom(request, deliveryRules.userID).id;

  const acted = await tx.db
    .selectFrom('threads_messages')
    .select((eb) => eb.fn.max('seq').as('seq'))
    .where('thread_id', '=', from)
    .where('state', '=', 'taken')
    .executeTakeFirst();

  await writeDelivery(tx, deliveryRules, {
    threadID: deliveryRules.tells,
    sender: 'threads',
    type: 'threads.exchangeLimit',
    exchange: deliveryRules.limit,
    delivery: {
      key: `exchange:${from}:${request.threadID}:${String(acted?.seq ?? 0)}`,
      value: { from, to: request.threadID, limit: deliveryRules.limit },
      copies: [],
      wake: true,
    },
  });
}
