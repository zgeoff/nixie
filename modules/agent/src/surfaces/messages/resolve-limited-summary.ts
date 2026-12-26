import type { WiredRead } from '@heynixie/kernel';
import { findMessageType } from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import type { SurfaceParts } from '../types.ts';
import { readThreadNames } from './read-thread-names.ts';
import { renderLimitedSummary } from './render-limited-summary.ts';

// What stands before the first message of a thread whose messages came past the wake limit, or null
// for any other message.
export async function resolveLimitedSummary(
  parts: SurfaceParts,
  message: Message,
  wired: WiredRead,
): Promise<string | null> {
  const limited = message.pastLimit;

  if (limited === undefined || message.from.kind !== 'thread') {
    return null;
  }

  const sender = await readThreadNames(parts, wired, message.from.threadID);

  return renderLimitedSummary({
    sender: sender.other,
    count: limited.count,
    cause: await readCause(parts, limited.wokenBy, wired),
    canReplyWake: limited.canReplyWake,
  });
}

const OWNER_ELEMENT = 'owner';
const REMINDER_ELEMENT = 'reminder';

// The word for what woke a thread: only a reminder is a timer, and a schedule or a late result is
// an outside event.
async function readCause(
  parts: SurfaceParts,
  waker: Message | null,
  wired: WiredRead,
): Promise<string> {
  if (waker === null) {
    return 'work you continued';
  }

  const from = waker.from;
  const shownAs = waker.value === null ? null : findMessageType(waker)?.pickShownAs(waker.value);

  // A brief stands for the user's words.
  if (from.kind === 'user' || (from.kind === 'feature' && shownAs === OWNER_ELEMENT)) {
    return `a message from ${parts.options.ownerName}`;
  }

  if (from.kind === 'thread') {
    const sender = await readThreadNames(parts, wired, from.threadID);

    return `a message from ${sender.other}`;
  }

  return shownAs === REMINDER_ELEMENT ? 'a timer' : 'an outside event';
}
