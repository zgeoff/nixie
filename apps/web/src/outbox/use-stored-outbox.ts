import { sendInputSchema } from '@heynixie/contract';
import { ignoreRejection } from '@zgeoff/std';
import type { Dispatch, SetStateAction } from 'react';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import type { OutboxMessage, ReadonlyDeep } from '../types';
import { audioRefusalReasons } from './audio-refusal-reasons';
import { isOutboxMessageStale } from './is-outbox-message-stale';
import { loadOutboxImages } from './load-outbox-images';
import { removeStaleOutboxImages } from './remove-stale-outbox-images';
import { updateDiscardedOutboxIDs } from './update-discarded-outbox-ids';
import type { AudioRefusalReason, OutboxEntry } from './use-outbox';
import { writeOutboxImages } from './write-outbox-images';

export interface StoredOutboxOptions {
  readonly entries: readonly OutboxEntry[];

  readonly forgottenClientMessageIDs: readonly string[];

  readonly now: () => number;
  readonly sendEntry: (message: OutboxMessage) => Promise<void>;
  readonly setEntries: Dispatch<SetStateAction<readonly OutboxEntry[]>>;
}

export function useStoredOutbox(options: StoredOutboxOptions): void {
  const [loaded, setLoaded] = useState(false);
  const now = options.now;
  const sendEntry = options.sendEntry;
  const setEntries = options.setEntries;
  const writtenImages = useRef(new Set<string>());

  useEffect(() => {
    const discarded = new Set(updateDiscardedOutboxIDs());

    const stored = readStoredMessages()
      .filter((record) => !discarded.has(record.message.clientMessageId))
      .map((record) => ({
        message: record.message,
        audioRefusal: record.audioRefusal,
        isStale: isOutboxMessageStale(record.message, now()),
      }));

    setEntries(stored.map((entry) => toStoredEntry(entry)));
    setLoaded(true);
    sendStoredMessages(stored, { sendEntry, setEntries, written: writtenImages.current });
  }, [now, sendEntry, setEntries]);

  useEffect(() => {
    if (loaded) {
      const forgotten = new Set([
        ...options.forgottenClientMessageIDs,
        ...updateDiscardedOutboxIDs(),
      ]);

      const merged = mergeStoredMessages(readStoredMessages(), options.entries).filter(
        (record) => !forgotten.has(record.message.clientMessageId),
      );

      writeStoredMessages(merged);

      ignoreRejection(
        writeStoredImages(
          merged.map((record) => record.message),
          writtenImages.current,
        ),
        'an image that was not written is written with the next change',
      );

      ignoreRejection(removeUnstoredImages(), 'a failed removal is reported to the browser');
    }
  }, [loaded, now, options.entries, options.forgottenClientMessageIDs]);
}

const storageKey = 'nixie.outbox';

// The files live in IndexedDB. Only their count is available when checking the saved message.
const storedMessagesSchema = z.array(
  z.object({
    ...sendInputSchema.shape,
    imageCount: z.int().positive().optional(),
    audioRefusal: z.enum(audioRefusalReasons).optional(),
  }),
);

// A stored message with the reason the API refused its audio, which a reload keeps so the message
// is never sent again.
interface StoredRecord {
  readonly message: OutboxMessage;
  readonly audioRefusal?: AudioRefusalReason | undefined;
}

function readStoredMessages(): readonly StoredRecord[] {
  const stored = globalThis.localStorage.getItem(storageKey);
  const json = stored === null ? [] : parseJSON(stored);
  const parsed = storedMessagesSchema.safeParse(json);

  if (!parsed.success) {
    return [];
  }

  return parsed.data
    .filter((item) => item.text.trim() !== '' || item.imageCount !== undefined)
    .map((item) => toStoredRecord(item));
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function toStoredRecord(
  stored: ReadonlyDeep<z.infer<typeof storedMessagesSchema>[number]>,
): StoredRecord {
  const { imageCount, audioRefusal, ...message } = stored;

  return {
    message: imageCount === undefined ? message : { ...message, unreadImages: imageCount },
    audioRefusal,
  };
}

interface StoredMessage extends StoredRecord {
  readonly isStale: boolean;
}

function toStoredEntry(stored: StoredMessage): OutboxEntry {
  if (stored.audioRefusal !== undefined) {
    return { message: stored.message, status: 'failed', audioRefusal: stored.audioRefusal };
  }

  return { message: stored.message, status: stored.isStale ? 'held' : 'sending' };
}

interface StoredSend {
  readonly sendEntry: StoredOutboxOptions['sendEntry'];
  readonly setEntries: StoredOutboxOptions['setEntries'];
  readonly written: Set<string>;
}

function sendStoredMessages(
  stored: readonly StoredMessage[],

  send: StoredSend,
): void {
  for (const entry of stored) {
    send.written.add(entry.message.clientMessageId);

    if (!entry.isStale && entry.audioRefusal === undefined) {
      ignoreRejection(send.sendEntry(entry.message), 'a failed send shows on its outbox entry');
    }

    ignoreRejection(
      loadStoredImages(entry.message, send.setEntries),
      'a message whose images do not load keeps its image count',
    );
  }
}

async function loadStoredImages(
  message: OutboxMessage,
  setEntries: StoredOutboxOptions['setEntries'],
): Promise<void> {
  const loaded = await loadOutboxImages(message);

  setEntries((current) =>
    current.map((entry) =>
      entry.message.clientMessageId === message.clientMessageId
        ? { ...entry, message: loaded }
        : entry,
    ),
  );
}

function mergeStoredMessages(
  stored: readonly StoredRecord[],
  entries: readonly OutboxEntry[],
): readonly StoredRecord[] {
  const held = new Set(entries.map((entry) => entry.message.clientMessageId));

  const others = stored.filter((record) => !held.has(record.message.clientMessageId));

  const unconfirmed = entries
    .filter((entry) => entry.status !== 'sent')
    .map((entry) => ({ message: entry.message, audioRefusal: entry.audioRefusal }));

  return [...others, ...unconfirmed];
}

function writeStoredMessages(records: readonly StoredRecord[]): void {
  if (records.length === 0) {
    globalThis.localStorage.removeItem(storageKey);
  } else {
    globalThis.localStorage.setItem(
      storageKey,
      JSON.stringify(records.map((record) => toStoredText(record))),
    );
  }
}

type StoredText = Omit<OutboxMessage, 'images' | 'unreadImages'> & {
  readonly imageCount?: number;
  readonly audioRefusal?: AudioRefusalReason;
};

function toStoredText(record: StoredRecord): StoredText {
  const message = record.message;
  const imageCount = message.images?.length ?? message.unreadImages ?? 0;

  return {
    clientMessageId: message.clientMessageId,
    spans: message.spans,
    text: message.text,
    thread: message.thread,
    ...(message.timeZone === undefined ? {} : { timeZone: message.timeZone }),
    ...(message.writtenAt === undefined ? {} : { writtenAt: message.writtenAt }),
    ...(imageCount === 0 ? {} : { imageCount }),
    ...(record.audioRefusal === undefined ? {} : { audioRefusal: record.audioRefusal }),
  };
}

async function writeStoredImages(
  messages: readonly OutboxMessage[],

  written: Set<string>,
): Promise<void> {
  const unwritten = messages.filter(
    (message) => (message.images?.length ?? 0) > 0 && !written.has(message.clientMessageId),
  );

  for (const message of unwritten) {
    written.add(message.clientMessageId);
  }

  await Promise.all(
    unwritten.map((message) =>
      writeOutboxImages(message.clientMessageId, message.images ?? []).catch(() => {
        written.delete(message.clientMessageId);
      }),
    ),
  );
}

// The images of a discarded message stay in the browser when this fails, and no page shows them.
async function removeUnstoredImages(): Promise<void> {
  try {
    await removeStaleOutboxImages(
      () => new Set(readStoredMessages().map((record) => record.message.clientMessageId)),
    );
  } catch (error) {
    globalThis.reportError(error);
  }
}
