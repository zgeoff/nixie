import type { AgentSurface, MessageReader, ThreadMessage } from '@heynixie/agent';
import { collectFileFields } from '@heynixie/files';
import {
  exchangeLimit,
  lateResult,
  readMessageType,
  runStopped,
  text,
  unanswered,
} from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import { z } from 'zod';
import { OUTSIDE_TEXT_MEANING } from '../tools/constants.ts';
import { renderOutsideText } from '../tools/render/render-outside-text.ts';
import { buildReplacedValue } from '../tools/translate/build-replaced-value.ts';
import { collectMeaningSlots } from '../tools/translate/collect-meaning-slots.ts';
import { resolveToolOutput } from '../tools/translate/resolve-tool-output.ts';
import { resolveLateText } from './resolve-late-text.ts';
import type { LateTextOptions } from './resolve-late-text.ts';

// Words a thread's message for a model: the user's as they wrote it, a feature's as it worded it, and
// a late result as the tools would have worded it at once.
export function makeMessageWording(options: LateTextOptions): AgentSurface['wordMessage'] {
  return async (message, reader): Promise<ThreadMessage> => {
    const source = { type: 'threads.message', id: message.id };
    const base = { messageID: message.id, atMs: message.atMs, source };
    const from = message.from;

    if (from.kind === 'thread' && from.threadID === reader.threadID) {
      const said = text.is(message) ? (message.value?.text ?? null) : null;

      return { ...base, from: 'assistant', text: said };
    }

    if (text.is(message) && from.kind === 'user') {
      const typed = message.value;

      const shortID = await options.surface.shortIDs.readShortID(source);

      return {
        ...base,
        from: 'owner',
        ...(shortID === null ? {} : { shortID }),
        ...(typed?.session === undefined ? {} : { sessionLabel: typed.session }),
        ...(typed?.zone === undefined ? {} : { zone: typed.zone }),
        ...(typed?.pasted === undefined ? {} : { pasted: typed.pasted }),
        ...(typed === null || typed.files.length === 0 ? {} : { files: typed.files }),
        text: typed === null ? null : typed.text,
      };
    }

    const worded = await resolveWords(options, message, reader);

    return worded.shownAs === 'owner'
      ? { ...base, from: 'owner', text: worded.text }
      : {
          ...base,
          from: 'sender',
          sender: message.type,
          ...(worded.shownAs === null ? {} : { messageType: worded.shownAs }),
          ...(worded.files === undefined ? {} : { files: worded.files }),
          ...(worded.pictures === undefined ? {} : { pictures: worded.pictures }),
          text: worded.text,
        };
  };
}

interface Worded {
  readonly text: string | null;

  // null for a plain message.
  readonly shownAs: string | null;

  // The files a thread sent with its words, and the pictures an author chose to show, by file ID.
  readonly files?: readonly string[];
  readonly pictures?: readonly string[];
}

// The element a late result reads in.
const OUTCOME = 'outcome';

async function resolveWords(
  options: LateTextOptions,
  message: Message,
  reader: MessageReader,
): Promise<Worded> {
  if (lateResult.is(message)) {
    const late = message.value;

    if (late === null) {
      return { text: null, shownAs: OUTCOME };
    }

    const operation = reader.findOperation(late.operation);

    const worded = await resolveLateText(
      options,
      {
        operation: late.operation,
        result: late.result,
        ...(late.edits === undefined ? {} : { edits: late.edits }),
        ...(late.later === undefined ? {} : { later: late.later }),
      },
      { operation, threadID: reader.threadID },
    );

    return worded.kind === 'text'
      ? { text: worded.text, shownAs: OUTCOME, pictures: worded.pictures }
      : { text: worded.reason, shownAs: OUTCOME };
  }

  if (runStopped.is(message)) {
    return { text: 'This work was stopped. Tidy up what you started, then end.', shownAs: null };
  }

  if (unanswered.is(message)) {
    return { text: 'The thread you asked has ended, and never answered.', shownAs: null };
  }

  if (exchangeLimit.is(message)) {
    return {
      text: `Two threads passed ${String(message.value?.limit ?? 0)} messages in a row without the owner writing, so nixie wakes neither with another. Tell the owner, and ask whether the work should go on.`,
      shownAs: 'task-messages',
    };
  }

  const type = readMessageType(message);
  const value = message.value;

  if (value === null) {
    return { text: null, shownAs: null };
  }

  if (type === null) {
    return { text: JSON.stringify(value), shownAs: null };
  }

  const schema = z.toJSONSchema(type.value, { io: 'output', unrepresentable: 'any' });

  const translated = await resolveToolOutput(
    schema,
    value,
    options.surface.shortIDs,
    options.surface.zone(),
  );

  const shown = buildReplacedValue(
    translated,
    collectMeaningSlots(schema, translated, OUTSIDE_TEXT_MEANING, 'any-branch').flatMap((slot) =>
      typeof slot.value === 'string' && slot.value !== ''
        ? [{ path: slot.path, value: renderOutsideText(slot.value) }]
        : [],
    ),
  );

  const fields = collectFileFields(schema, value);
  const pictures = fields.filter((found) => found.isShown).map((found) => found.fileID);

  return {
    pictures,
    ...(text.is(message) ? { files: message.value?.files ?? [] } : {}),
    text: type.words?.(shown) ?? JSON.stringify(shown),
    shownAs: type.shownAs?.(value) ?? null,
  };
}
