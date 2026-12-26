import type { EventLog, JsonObject, SubjectRef } from '@heynixie/events';
import { readImportedFile } from '@heynixie/files/import';
import { MAIL_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '@heynixie/mail';
import type { ReadTransaction } from '@heynixie/storage';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import type { MailFile, V1Mail } from './types.ts';

export interface StagedEvent {
  readonly kind: string;
  readonly actorID: string;
  readonly shortID: string | null;
  readonly atMs: number;
  readonly clear: JsonObject;

  // null when it can't be read back
  readonly payload: JsonObject | null;
}

export interface StagedMail {
  // the events of the mail, and of the thread when it starts one
  readonly events: readonly StagedEvent[];

  // the file of each attachment, or null for one with no file, or with bytes that don't open
  readonly files: readonly (MailFile | null)[];
}

const attachment = z.object({ fileID: z.string().nullable() });
const words = z.object({ attachments: z.array(attachment) });

export async function readStagedMail(target: StagedStore, mail: V1Mail): Promise<StagedMail> {
  const events = await target.read(async (tx, log) => ({
    thread: mail.startsThread
      ? await readEvents(tx, log, { type: THREAD_SUBJECT_TYPE, id: mail.threadID })
      : [],
    own: await readEvents(tx, log, { type: MAIL_SUBJECT_TYPE, id: mail.mailID }),
  }));

  const read = words.safeParse(events.own[0]?.payload);
  const files: (MailFile | null)[] = [];

  for (const listed of read.data?.attachments ?? []) {
    const fileID = listed.fileID;
    const file = fileID === null ? null : await readImportedFile(target, fileID);
    const bytes = file?.bytes ?? null;
    const kept = fileID === null || bytes === null ? null : { fileID, bytes };

    files.push(kept);
  }

  return { events: [...events.thread, ...events.own], files };
}

// A mail has two events at most, and its thread one.
const EVENTS_PER_SUBJECT = 10;

async function readEvents(
  tx: ReadTransaction,
  log: EventLog,
  subject: SubjectRef,
): Promise<readonly StagedEvent[]> {
  const found: StagedEvent[] = [];

  for (const event of await log.read(tx, { subject, limit: EVENTS_PER_SUBJECT })) {
    const payload = await log.readPayload(tx, event.eventID);

    const kept = payload.kind === 'present' ? payload.payload : null;

    found.push({
      kind: event.kind,
      actorID: event.actorID,
      shortID: event.shortID,
      atMs: event.atMs,
      clear: event.clear,
      payload: kept,
    });
  }

  return found;
}
