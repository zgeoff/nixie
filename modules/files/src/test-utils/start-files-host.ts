import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import { defineFeature, field } from '@heynixie/kernel';
import type { Actor, SubjectRef } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { FILES_SERVICE, FILE_KINDS, FILE_SUBJECT_TYPE } from '../constants.ts';
import type { FilesOptions } from '../create-files-service.ts';
import { createFilesUse } from '../create-files-use.ts';
import { files } from '../files.ts';
import { FILES_MIGRATIONS } from '../schema/files-migrations.ts';
import type { FilesTables, NewFile, SaveOptions } from '../types.ts';
import { createOutsideStorage } from './create-outside-storage.ts';
import { createShed } from './create-shed.ts';

export type FilesHost = Awaited<ReturnType<typeof startFilesHost>>;

const USER: Actor = { id: 'user', label: 'you' };
const ASSISTANT: Actor = { id: 'assistant', label: 'the assistant' };
const READS = ['files.open', 'files.look', 'files.list', 'files.upload', 'kernel.forget'] as const;
const GIVEN_FILE = field.file();
const GIVEN = z.toJSONSchema(z.object({ files: z.array(GIVEN_FILE) }));
const LISTED_FILE = z.looseObject({ file: z.string(), name: z.string().nullable() });
const LIST = z.object({ files: z.array(LISTED_FILE), next: z.int().nullable() });

// A host whose shed and attic features save files, in the threads home and task and any other. The
// thread home opens every upload.
export async function startFilesHost(changed: Partial<FilesOptions> = {}) {
  const outside = createOutsideStorage();
  const sent = { messages: 0 };

  const createParts = () => ({
    shed: createShed(),
    attic: createAttic(),
    service: files.create({
      storage: outside.storage,
      userID: USER.id,
      threadType: 'desk.thread',
      opensUploads: (threadID) => threadID === 'home',
      scrubBytes: (bytes) => bytes,
      uploads: [{ types: ['image/png', 'image/jpeg'], maxBytes: 25 * 1024 * 1024 }],
      ...changed,
    }),
  });

  const current = { parts: createParts() };
  const listFeatures = () => [current.parts.shed.feature, current.parts.attic.feature];
  const listServices = () => [current.parts.service, buildSubjectsService('desk', ['thread'])];

  const running = {
    host: await startTestHost({
      features: listFeatures(),
      services: listServices(),
      actors: [USER, ASSISTANT],
    }),
  };

  const act = (actor: Actor, cause: readonly SubjectRef[], operation: string, input: unknown) =>
    running.host.host.capability(actor, [...READS], { cause }).actByName(operation, input);

  const actInThread = (threadID: string, operation: string, input: unknown) =>
    act(ASSISTANT, [toThread(threadID)], operation, input);

  const readSavedEventID = async (fileID: string) => {
    const event = await running.host.store.withReadTransaction((tx) =>
      EVENTS_OWNER.toTables(tx)
        .selectFrom('events_log')
        .select('event_id')
        .where('kind', '=', FILE_KINDS.saved)
        .where('subject_id', '=', fileID)
        .executeTakeFirstOrThrow(),
    );

    return event.event_id;
  };

  return {
    outside,
    actInThread,
    act: (operation: string, input: unknown) => act(USER, [], operation, input),

    // Your own look through a client, which keeps no result.
    look: (operation: string, input: unknown) =>
      running.host.host
        .capability(USER, [...READS], { inspection: true })
        .actByName(operation, input),

    // One page of files.list, as you read it.
    readList: async (input: object = {}) => {
      const listed = await act(USER, [], 'files.list', { limit: 30, ...input });

      invariant(listed.kind === 'done', `the list ended ${JSON.stringify(listed)}`);

      return LIST.parse(listed.value);
    },

    // Stages a file and saves it, as a feature does for a thread, or as a worker for none.
    writeFile: async (
      threadID: string | null,
      given: Partial<NewFile>,
      options: Partial<SaveOptions> & { readonly by?: 'shed' | 'attic' } = {},
    ) => {
      const { by = 'shed', ...saveOptions } = options;
      const use = current.parts[by].files;

      const asker =
        threadID === null
          ? undefined
          : { action: { actor: ASSISTANT, cause: [toThread(threadID)] } };

      const staged = await use.stage(
        {
          name: 'beds.csv',
          mediaType: 'text/csv',
          bytes: new TextEncoder().encode('beans,4'),
          ...given,
        },
        asker,
      );

      const saved = await running.host.host.writePorts((wired) =>
        use.save(wired, staged, { copies: [], ...saveOptions }),
      );

      return saved.id;
    },

    // Uploads a picture as you, and sends it to the thread in a message. Returns both IDs.
    sendUpload: async (threadID: string, name: string, picture: Uint8Array) => {
      const made = await act(USER, [], 'files.upload', {
        mediaType: 'image/png',
        bytes: picture.length,
      });

      invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

      const file = z.object({ file: z.string() }).parse(made.value).file;

      const written = await current.parts.service.web.writeUpload(file, { name, bytes: picture });

      invariant(written.kind === 'stored', `the bytes ended ${written.kind}`);

      sent.messages += 1;

      const message = { type: 'shed.sitting', id: `message-${String(sent.messages)}` };

      const refused = await running.host.host.writePorts((wired) =>
        current.parts.service.give(wired, {
          schema: GIVEN,
          value: { files: [file] },
          threadID,
          message,
          from: { kind: 'action', action: { actor: USER, cause: [] } },
        }),
      );

      invariant(refused === null, 'the message was refused');

      return { file, message: message.id };
    },

    // Gives a saved file on to a thread, as a feature that hands its file over does.
    giveFile: (file: string, threadID: string) =>
      running.host.host.writePorts((wired) =>
        current.parts.service.give(wired, {
          schema: GIVEN,
          value: { files: [file] },
          threadID,
          message: { type: 'shed.sitting', id: `given-${file}` },
          from: { kind: 'feature', name: 'shed' },
        }),
      ),
    forgetFile: (fileID: string) =>
      act(USER, [], 'kernel.forget', { subject: { type: FILE_SUBJECT_TYPE, id: fileID } }),
    forgetMessage: (messageID: string) =>
      running.host.host.writePorts((wired) => current.parts.shed.forget(wired, messageID)),

    // Reads a file as a worker of the feature does, for nobody.
    readOwn: (by: 'shed' | 'attic', fileID: string) =>
      current.parts[by].files.readOwn(
        { read: (work) => running.host.read(current.parts[by].feature, work) },
        fileID,
      ),

    // Reads what a file was made with, as a feature does before it saves a copy.
    readMadeWith: (fileID: string) =>
      running.host.host.readPorts((wired) => current.parts.shed.files.readMadeWith(wired, fileID)),

    // Reads a file's facts in the transaction of an operation's check, for the thread that acts.
    readInfoInCheck: (threadID: string, fileID: string) =>
      running.host.read(current.parts.shed.feature, (tx) =>
        current.parts.shed.files.readInfo(
          { wired: tx.wired, action: { actor: ASSISTANT, cause: [toThread(threadID)] } },
          fileID,
        ),
      ),

    // The kinds of the events whose sealed payload holds the text.
    readKindsHolding: async (text: string) => {
      const rows = await running.host.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx).selectFrom('events_log').select('kind').distinct().execute(),
      );

      const holding: string[] = [];

      for (const row of rows) {
        const payloads = await running.host.readKindPayloads(row.kind);

        if (JSON.stringify(payloads).includes(text)) {
          holding.push(row.kind);
        }
      }

      return holding.toSorted();
    },

    // Every row the projection holds of a file, and of a thread that opens one.
    readRows: () =>
      running.host.store.withReadTransaction(async (tx) => {
        const tables = buildOwner<FilesTables>(FILES_SERVICE, FILES_MIGRATIONS).toTables(tx);

        const rows = await tables
          .selectFrom('files_files')
          .selectAll()
          .orderBy('file_id')
          .execute();

        const opens = await tables.selectFrom('files_opens').selectAll().execute();

        return { files: rows, opens };
      }),
    readKeptIDs: (savedBeforeMs: number) =>
      running.host.host.readPorts((wired) =>
        current.parts.service.listKept(wired, { savedBeforeMs }),
      ),
    seedDamagedFile: async (fileID: string) => {
      const eventID = await readSavedEventID(fileID);

      await seedDamagedPayload(running.host.store, eventID);
    },

    // Restarts on a store whose tables an older release filled, so each projection is due again.
    restartStale: async () => {
      await seedStaleProjections(running.host.store);

      current.parts = createParts();

      running.host = await running.host.restart(listFeatures(), listServices());
    },
    get host() {
      return running.host;
    },
    get service() {
      return current.parts.service;
    },
  };
}

// A second feature with files of its own.
function createAttic() {
  const kit = defineFeature<object>()({
    name: 'attic',
    subjects: { box: { shortIDPrefix: 'box', forget: 'plain' } },
    migrations: [],
    uses: { files: createFilesUse() },
  });

  return { feature: kit.feature({ operations: {} }), files: kit.uses.files };
}

function toThread(threadID: string): SubjectRef {
  return { type: 'desk.thread', id: threadID };
}
