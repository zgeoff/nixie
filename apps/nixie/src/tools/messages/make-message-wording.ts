import type { MessageReader, ThreadMessage } from '@heynixie/agent';
import {
  findMessageType,
  lateResult,
  runStopped,
  text,
  unanswered,
  wakeLimitReached,
} from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';
import { resolveLateWords } from './resolve-late-words.ts';
import { resolveLimitedSummary } from './resolve-limited-summary.ts';
import { resolveTypedWords } from './resolve-typed-words.ts';
import type { MessageWordingOptions, MessageWords } from './types.ts';

const UNWORDED_TEXT = 'nixie could not show this message.';

// Words each message of a thread as its model reads it: IDs as short IDs, times in the zone, text from
// outside fenced, and a line for each file. Only the user's own words, and those a feature sends in
// their place, such as a task's brief, read as the user's.
export function makeMessageWording(options: MessageWordingOptions) {
  return async (message: Message, reader: MessageReader): Promise<ThreadMessage> => {
    const source = { type: 'threads.message', id: message.id };

    const shortID = await options.surface.shortIDs.readShortID(source);

    const base = {
      messageID: message.id,
      atMs: message.atMs,
      source,
      ...(shortID === null ? {} : { shortID }),
      ...(message.dueAtMs === undefined ? {} : { dueAtMs: message.dueAtMs }),
    };

    if (message.from.kind === 'thread' && message.from.threadID === reader.threadID) {
      return {
        ...base,
        from: 'assistant',
        text: text.is(message) ? (message.value?.text ?? null) : null,
      };
    }

    if (message.value === null) {
      return { ...base, from: message.from.kind === 'user' ? 'owner' : 'sender', text: null };
    }

    try {
      const said = await resolveSaid(options, message, reader);

      return { ...base, ...said };
    } catch (error) {
      options.surface.report?.({
        source: `message ${message.id}`,
        error: error instanceof Error ? error.name : typeof error,
      });

      return { ...base, from: 'sender', text: UNWORDED_TEXT, messageType: 'message' };
    }
  };
}

async function resolveSaid(
  options: MessageWordingOptions,
  message: Message,
  reader: MessageReader,
): Promise<Pick<ThreadMessage, 'from'> & MessageWords> {
  if (isOwnersWords(message)) {
    const typed = await resolveTypedWords(options, message, reader.threadID);

    return { from: 'owner', text: typed.text, ...pickDevice(message.value) };
  }

  const words = await resolveWords(options, message, reader);
  const summary = await resolveLimitedSummary(options, message);

  return {
    from: 'sender',
    ...words,
    ...(summary === null ? {} : { text: `${summary}\n\n${words.text ?? ''}` }),
  };
}

const OWNER_ELEMENT = 'owner';

// Whether these are words the user typed, or words a feature sends in their place. A press of the
// user's, such as Retry, is nixie's to tell.
function isOwnersWords(message: Message): boolean {
  if (message.from.kind === 'user' && text.is(message)) {
    return true;
  }

  return (
    (message.from.kind === 'user' || message.from.kind === 'feature') &&
    findMessageType(message)?.pickShownAs(message.value) === OWNER_ELEMENT
  );
}

function pickDevice(value: unknown): Pick<ThreadMessage, 'session' | 'zone' | 'writtenAtMs'> {
  const device = isRecord(value) ? value : {};
  const session = device['session'];
  const zone = device['zone'];
  const writtenAtMs = device['writtenAtMs'];

  return {
    ...(typeof session === 'string' ? { session } : {}),
    ...(typeof zone === 'string' ? { zone } : {}),
    ...(typeof writtenAtMs === 'number' ? { writtenAtMs } : {}),
  };
}

// The service's own messages have no words of their own, and every other type words its value.
async function resolveWords(
  options: MessageWordingOptions,
  message: Message,
  reader: MessageReader,
): Promise<MessageWords> {
  if (lateResult.is(message) && message.value !== null) {
    const late = await resolveLateWords(options, message.value, {
      threadID: reader.threadID,
      listing: reader.findOperation(message.value.operation),
    });

    return { ...late, messageType: 'outcome' };
  }

  if (unanswered.is(message)) {
    return { text: 'A thread that you asked ended without an answer.', messageType: 'message' };
  }

  if (runStopped.is(message)) {
    return { text: 'Your run was stopped.', messageType: 'message' };
  }

  if (wakeLimitReached.is(message) && message.value !== null) {
    const sender = await readThreadName(options, message.value.from);
    const reading = await readThreadName(options, message.value.to);

    return {
      text: `The exchange between ${sender} and ${reading} reached ${String(message.value.times)} messages with no message from ${options.ownerName}, timer or outside event, so the last one did not wake ${reading}. They will read it at their next wake.`,
      messageType: 'task-limit',
    };
  }

  return resolveTypedWords(options, message, reader.threadID);
}

async function readThreadName(options: MessageWordingOptions, id: string): Promise<string> {
  const shortID = await options.surface.shortIDs.readShortID({ type: 'threads.thread', id });

  return shortID ?? id;
}
