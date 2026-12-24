import type { QuotingText } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import { findMessageType } from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import type { SurfaceParts } from '../types.ts';
import { renderLimitedSummary } from './render-limited-summary.ts';

// What stands before the first message of a thread whose messages came past the wake limit, or null
// for any other message.
export async function resolveLimitedSummary(
  parts: SurfaceParts,
  message: Message,
  wired: WiredRead,
): Promise<QuotingText | null> {
  const limited = message.pastLimit;

  if (limited === undefined || message.from.kind !== 'thread') {
    return null;
  }

  const sender = await parts.options.threadNames(wired, message.from.threadID);
  const cause = await readCause(parts, limited.wokenBy, wired);

  return {
    text: renderLimitedSummary({
      sender: sender.other,
      count: limited.count,
      cause: cause.text,
      canReplyWake: limited.canReplyWake,
    }),
    sources: [...sender.sources, ...cause.sources],
  };
}

const OWNER_ELEMENT = 'owner';
const REMINDER_ELEMENT = 'reminder';

// v1's word for what woke a thread: only a reminder is a timer, and a schedule or a late result is an
// outside event.
async function readCause(
  parts: SurfaceParts,
  waker: Message | null,
  wired: WiredRead,
): Promise<QuotingText> {
  if (waker === null) {
    return { text: 'work you continued', sources: [] };
  }

  const from = waker.from;
  const shownAs = waker.value === null ? null : findMessageType(waker)?.pickShownAs(waker.value);

  // A brief stands for the user's words.
  if (from.kind === 'user' || (from.kind === 'feature' && shownAs === OWNER_ELEMENT)) {
    return { text: `a message from ${parts.options.ownerName}`, sources: [] };
  }

  if (from.kind === 'thread') {
    const sender = await parts.options.threadNames(wired, from.threadID);

    return { text: `a message from ${sender.other}`, sources: sender.sources };
  }

  return { text: shownAs === REMINDER_ELEMENT ? 'a timer' : 'an outside event', sources: [] };
}
