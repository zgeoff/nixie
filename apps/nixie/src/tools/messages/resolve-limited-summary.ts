import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { findMessageType } from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';
import { renderLimitedSummary } from './render-limited-summary.ts';
import type { MessageWordingOptions } from './types.ts';

// What stands before the first message of a thread whose messages came past the wake limit, or null
// for any other message.
export async function resolveLimitedSummary(
  options: MessageWordingOptions,
  message: Message,
): Promise<string | null> {
  const limited = message.pastLimit;

  if (limited === undefined) {
    return null;
  }

  return renderLimitedSummary({
    sender: await readSenderName(options, message),
    count: limited.count,
    cause: await readCause(options, limited.wokenBy),
    canReplyWake: limited.canReplyWake,
  });
}

// The thread a message came from, as the rest of what the model reads names it: a task by its name,
// where the message says it, and any other thread by its short ID.
async function readSenderName(options: MessageWordingOptions, message: Message): Promise<string> {
  const id = message.from.kind === 'thread' ? message.from.threadID : message.id;

  if (id === CONVERSATION_THREAD_ID) {
    return 'the conversation';
  }

  if (isRecord(message.value) && typeof message.value['name'] === 'string') {
    return `"${message.value['name']}"`;
  }

  const shortID = await options.surface.shortIDs.readShortID({ type: 'threads.thread', id });

  return shortID ?? id;
}

const OWNER_ELEMENT = 'owner';
const REMINDER_ELEMENT = 'reminder';

// v1's word for what woke a thread: only a reminder is a timer, and a schedule or a late result is an
// outside event.
async function readCause(options: MessageWordingOptions, waker: Message | null): Promise<string> {
  if (waker === null) {
    return 'work you continued';
  }

  const from = waker.from;
  const shownAs = waker.value === null ? null : findMessageType(waker)?.pickShownAs(waker.value);

  // A brief stands for the user's words.
  if (from.kind === 'user' || (from.kind === 'feature' && shownAs === OWNER_ELEMENT)) {
    return `a message from ${options.ownerName}`;
  }

  if (from.kind === 'thread') {
    const name = await readSenderName(options, waker);

    return `a message from ${name}`;
  }

  return shownAs === REMINDER_ELEMENT ? 'a timer' : 'an outside event';
}
