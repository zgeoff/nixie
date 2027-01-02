import type { JsonValue, WiredRead, WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE, THREAD_KINDS } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { Delivered, Delivery, GiveFiles, GivenFiles, Sender, ThreadsScope } from '../types.ts';
import { readWakeTimes } from './read-wake-times.ts';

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

export interface WakeLimit {
  // A number, or a read of one that can change while nixie runs. The read is asked in the transaction
  // that needs the number, and gives a whole number. 0 is no limit.
  readonly times: number | ((wired: WiredRead) => Promise<number>);
}

// What the distribution and the installed types decide about messages.
export interface DeliveryFacts {
  readonly isUserMessage: (actorID: string) => boolean;

  // Whether only the user's own view shows messages of a type.
  readonly isForUser: (type: string) => boolean;

  // Whether a type holds words that the record shows and search finds.
  readonly hasWords: (type: string) => boolean;

  // How many wakes in a row threads may give each other.
  readonly wakeLimit: WakeLimit;

  // The JSON Schema of a type that marks a file, or null for a type that marks none.
  readonly findFileSchema: (type: string) => GivenFiles['schema'] | null;

  // The JSON Schema of an operation's output, or null once no installed feature has the operation, or
  // when the distribution gives no files.
  readonly findOutputSchema: (operation: string) => GivenFiles['schema'] | null;
  readonly giveFiles: GiveFiles;
}

// Writes one message on a thread, in the sender's transaction. A repeat of a key delivers nothing
// new, a thread that has ended takes nothing, and a message whose files can't be given keeps nothing.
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
    .select(['message_id', 'delivered_wake', 'wake_limit_reached'])
    .where('thread_id', '=', request.threadID)
    .where('sender', '=', request.sender)
    .where('sender_key', '=', keyDigest)
    .executeTakeFirst();

  if (repeat !== undefined) {
    return {
      kind: 'accepted',
      messageID: repeat.message_id,
      wakes: repeat.delivered_wake === 1,
      isRepeat: true,
      ...(repeat.wake_limit_reached === 1 ? { wakeLimitReached: true } : {}),
    };
  }

  if (thread.state === 'ended') {
    return { kind: 'ended' };
  }

  const wakesInRow = await readWakesInRow(tx, request);

  // Only a message from a thread has a count, so no other asks for the limit.
  const times = wakesInRow === 0 ? null : await readWakeTimes(tx.wired, facts.wakeLimit);
  const isPastLimit = times !== null && wakesInRow > times;
  const isForUser = facts.isForUser(request.type);
  const wakes = delivery.wake !== false && !isPastLimit && !isForUser;
  const isWakeRefused = delivery.wake !== false && isPastLimit && !isForUser;
  const message = tx.newSubject(MESSAGE_SUBJECT_TYPE);
  const schema = facts.findFileSchema(request.type);

  // Before anything is written, so a refusal leaves nothing to take back.
  const refused =
    schema === null
      ? null
      : await facts.giveFiles(tx.wired, {
          schema,
          value: delivery.value,
          threadID: request.threadID,
          message: delivery.reference ?? message,
          from: toGiver(request),
        });

  if (refused !== null) {
    return refused;
  }

  await tx.append({
    kind: THREAD_KINDS.delivered,
    subject: message,

    references: [
      ...(request.actionID === undefined
        ? []
        : [{ role: 'quotes', target: { type: 'kernel.action', id: request.actionID } }]),
      ...(delivery.reference === undefined ? [] : [{ role: 'quotes', target: delivery.reference }]),
    ],
    clear: {
      threadID: request.threadID,
      type: request.type,
      sender: request.sender,
      keyDigest,
      from: { ...toStoredFrom(request, facts.isUserMessage) },
      wakes,
      ...(delivery.wakeChain === undefined ? {} : { wakeChain: delivery.wakeChain.kind }),
      ...(isWakeRefused ? { wakeLimitReached: true } : {}),
      wakesAtMs: typeof delivery.wake === 'object' ? delivery.wake.atMs : 0,
      wakesInRow,
      actionID: request.actionID ?? null,
      isHeld: request.isHeld === true,
      isForUser,
      ...(delivery.about === undefined ? {} : { about: delivery.about }),
    },

    // The type again beside the value, so the record's search reads words only from a type that
    // says it holds them, and never from a typed value that has a text field.
    payload: {
      type: request.type,
      value: delivery.reference === undefined ? delivery.value : null,
      ...(delivery.reference === undefined ? {} : { reference: { ...delivery.reference } }),
      ...(facts.hasWords(request.type) ? { hasWords: true } : {}),
      ...(delivery.dueAtMs === undefined ? {} : { dueAtMs: delivery.dueAtMs }),
    },
  });

  return {
    kind: 'accepted',
    messageID: message.id,
    wakes,
    ...(isWakeRefused ? { wakeLimitReached: true } : {}),
  };
}

// One more than the count the sending thread's step fixed as it began, whatever the step has taken
// since. Anyone else, such as the user, a timer or a feature, starts a new count.
async function readWakesInRow(
  tx: WriteTx<ThreadsScope>,
  request: DeliveryRequest,
): Promise<number> {
  const from = request.delivery.from;
  const wakeChain = request.delivery.wakeChain;

  if (wakeChain?.kind === 'reset' || request.delivery.wake === false) {
    return 0;
  }

  const source = wakeChain?.from ?? (from !== undefined && 'thread' in from ? from.thread : null);
  const sender = source === null ? null : await readThreadRow(tx, source);

  if (sender === null) {
    return wakeChain?.kind === 'peer' ? 1 : 0;
  }

  return sender.wakes_in_row + 1;
}

function toGiver(request: DeliveryRequest): GivenFiles['from'] {
  const from = request.delivery.from;
  const givenBy = request.delivery.givenBy;

  if (givenBy !== undefined) {
    return { kind: 'thread', threadID: givenBy };
  }

  if (from === undefined) {
    return { kind: 'feature', name: request.sender };
  }

  return 'thread' in from
    ? { kind: 'thread', threadID: from.thread }
    : { kind: 'action', action: from.action };
}

interface StoredFrom {
  readonly kind: Exclude<Sender['kind'], 'heard'>;
  readonly id: string;
  readonly actionID: string | null;
}

function toStoredFrom(
  request: DeliveryRequest,
  isUserMessage: DeliveryFacts['isUserMessage'],
): StoredFrom {
  const from = request.delivery.from;

  if (from === undefined) {
    return { kind: 'feature', id: request.sender, actionID: null };
  }

  if ('thread' in from) {
    return { kind: 'thread', id: from.thread, actionID: null };
  }

  const actorID = from.action.actor.id;

  return { kind: isUserMessage(actorID) ? 'user' : 'actor', id: actorID, actionID: from.action.id };
}
