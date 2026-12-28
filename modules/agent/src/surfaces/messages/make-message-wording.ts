import type { SubjectRef } from '@heynixie/kernel';
import {
  findMessageType,
  lateResult,
  runStopped,
  text,
  waitBroken,
  wakeLimitReached,
} from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';
import type { ThreadMessage } from '../../types.ts';
import { fillListing } from '../../words/schema/fill-listing.ts';
import { readShownZone } from '../read-shown-zone.ts';
import type { MessageReader, OpenedSurfaces, PlacedReader, SurfaceParts } from '../types.ts';
import { renderBrokenWait } from './render-broken-wait.ts';
import { resolveLateWords } from './resolve-late-words.ts';
import { resolveLimitedSummary } from './resolve-limited-summary.ts';
import { resolveTypedWords } from './resolve-typed-words.ts';
import type { MessageWords } from './types.ts';

const UNWORDED_TEXT = 'nixie could not show this message.';

// Words each message of a thread as its model reads it: IDs as short IDs, times in the zone, text from
// outside or by a model fenced, with the files it holds beside the words. Only the user's own words,
// and those a feature sends in their place, such as a task's brief, read as the user's.
export function makeMessageWording(allParts: SurfaceParts): OpenedSurfaces['wordMessage'] {
  return (wired, message, reader) => {
    const parts = pickReaderParts(allParts, reader.standInName);

    const base = {
      messageID: message.id,
      atMs: message.atMs,
      source: { type: 'threads.message', id: message.id },
      ...(message.dueAtMs === undefined ? {} : { dueAtMs: message.dueAtMs }),
    };

    const held: { shortID: string | null } = { shortID: null };

    const buildNamed = () => ({
      ...base,
      ...(held.shortID === null ? {} : { shortID: held.shortID }),
    });

    const readerName = reader.isForUser === true ? 'the user' : reader.threadID;

    return parts.faults.wordOrHold<ThreadMessage>({
      key: `${readerName}/message/${message.id}`,
      source: `message ${message.id}`,
      ...(reader.triesOnce === true ? { maxTries: 1 } : {}),
      word: async () => {
        held.shortID = await parts.host.shortIDs.readShortID(base.source, wired);

        const said = await resolveAuthored(parts, message, { ...reader, wired });

        return { ...buildNamed(), ...said };
      },
      buildUnshown: () => ({
        ...buildNamed(),
        from: 'sender',
        text: UNWORDED_TEXT,
        messageType: 'message',
      }),
    });
  };
}

// What a thread that may not know the user reads by: the name that stands in for theirs, and no other
// thread's name.
function pickReaderParts(parts: SurfaceParts, standInName: string | undefined): SurfaceParts {
  return standInName === undefined
    ? parts
    : {
        ...parts,
        options: {
          ...parts.options,
          ownerName: standInName,
          readThreadNames: () => Promise.resolve({ other: 'another thread' }),
        },
      };
}

type AuthoredWords = Pick<ThreadMessage, 'from' | 'isSpoken' | 'isCutShort'> &
  Partial<MessageWords> &
  Pick<MessageWords, 'text'>;

// The thread's own words come back as it said them, and a message whose words have gone has none.
async function resolveAuthored(
  parts: SurfaceParts,
  message: Message,
  reader: MessageReader & Pick<PlacedReader, 'wired'>,
): Promise<AuthoredWords> {
  if (message.from.kind === 'thread' && message.from.threadID === reader.threadID) {
    return {
      from: 'assistant',
      text: text.is(message) ? (message.value?.text ?? null) : null,
      ...(message.isCutShort === true ? { isCutShort: true } : {}),
    };
  }

  if (message.value === null) {
    return { from: isFromOwner(message) ? 'owner' : 'sender', text: null };
  }

  const zone = await readShownZone(parts.host, reader.wired, reader.zone);

  return resolveSaid(parts, message, {
    wired: reader.wired,
    zone,
    threadID: reader.threadID,
    ...(reader.isForUser === undefined ? {} : { isForUser: reader.isForUser }),
    ...(reader.triesOnce === undefined ? {} : { triesOnce: reader.triesOnce }),
    ...(reader.standInName === undefined ? {} : { standInName: reader.standInName }),
    findListing: reader.findListing,
  });
}

function isFromOwner(message: Message): boolean {
  return message.from.kind === 'user' || message.from.kind === 'heard';
}

type SaidReader = PlacedReader & Pick<MessageReader, 'findListing' | 'standInName'>;

async function resolveSaid(
  parts: SurfaceParts,
  message: Message,
  reader: SaidReader,
): Promise<Pick<ThreadMessage, 'from' | 'isSpoken'> & MessageWords> {
  if (isOwnersWords(message)) {
    const { messageType: _, ...typed } = await resolveTypedWords(parts, message, reader);

    return {
      from: 'owner',
      ...typed,
      ...(reader.standInName === undefined ? pickDevice(message.value) : {}),
      ...(message.from.kind === 'heard' ? { isSpoken: true } : {}),
    };
  }

  const words = await resolveWords(parts, message, reader);
  const summary = await resolveLimitedSummary(parts, message, reader.wired);

  if (summary === null) {
    return { from: 'sender', ...words };
  }

  const lead = `${summary}\n\n`;

  // The words now start after the summary, and so does each part of them that was pasted.
  const pasted = words.pasted?.map((span) => ({
    ...span,
    start: span.start + lead.length,
    end: span.end + lead.length,
  }));

  return {
    from: 'sender',
    ...words,
    text: `${lead}${words.text ?? ''}`,
    ...(pasted === undefined ? {} : { pasted }),
  };
}

const OWNER_ELEMENT = 'owner';

// Whether these are words the user typed or said, or words a feature sends in their place. A press of
// the user's, such as Retry, is nixie's to tell.
function isOwnersWords(message: Message): boolean {
  if (isFromOwner(message) && text.is(message)) {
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
  parts: SurfaceParts,
  message: Message,
  reader: SaidReader,
): Promise<MessageWords> {
  if (lateResult.is(message) && message.value !== null) {
    const listing = reader.findListing(message.value.operation);

    const triggers = await parts.options.triggers?.(reader.wired, reader.threadID);

    return resolveLateWords(parts, message.value, {
      ...reader,
      messageID: message.id,
      listing:
        listing === null
          ? null
          : fillListing(
              parts.tools.word(listing, { findListing: reader.findListing }) ?? listing,
              triggers ?? [],
            ),
    });
  }

  if (runStopped.is(message)) {
    return { text: 'Your run was stopped.', messageType: 'message' };
  }

  if (wakeLimitReached.is(message) && message.value !== null) {
    const sender = await readShownID(parts, toThread(message.value.from), reader);
    const reading = await readShownID(parts, toThread(message.value.to), reader);

    return {
      text: `The exchange between ${sender} and ${reading} reached ${String(message.value.times)} messages with no message from ${parts.options.ownerName}, timer or outside event, so the last one did not wake ${reading}. They will read it at their next wake.`,
      messageType: 'task-limit',
    };
  }

  if (waitBroken.is(message) && message.value !== null) {
    const broken = message.value;

    const triggerID = await readShownID(parts, { type: 'threads.wait', id: broken.waitID }, reader);

    return {
      text: renderBrokenWait({ on: broken.on, reason: broken.reason, triggerID }),
      messageType: 'message',
    };
  }

  return resolveTypedWords(parts, message, reader);
}

// A subject by its short ID, which the thread that reads it may write back.
async function readShownID(
  parts: SurfaceParts,
  subject: SubjectRef,
  reader: PlacedReader,
): Promise<string> {
  const shortID = await parts.host.shortIDs.readShortID(subject, reader.wired);

  return shortID ?? subject.id;
}

function toThread(id: string): SubjectRef {
  return { type: 'threads.thread', id };
}
