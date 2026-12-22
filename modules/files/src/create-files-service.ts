import { createContentKey, sealBytes, unsealBytes } from '@heynixie/events';
import { declined, defineFeature } from '@heynixie/kernel';
import type {
  Feature,
  InvalidInput,
  Service,
  ServiceContext,
  SubjectRef,
  WiredReadPort,
} from '@heynixie/kernel';
import type { z } from 'zod';
import { attachKey, readAttachable } from './attach-key.ts';
import type { FilesPorts } from './attach-key.ts';
import { findAudioInfo } from './audio/find-audio-info.ts';
import { isAudioReadableType } from './audio/is-audio-readable-type.ts';
import {
  BYTES_SUBJECT_TYPE,
  FILES_SERVICE,
  FILE_KINDS,
  FILE_SUBJECT_TYPE,
  PICTURE_LONG_EDGE,
  STORED_PICTURE_MAX_BYTES,
} from './constants.ts';
import { buildMarkedSchema } from './fields/build-marked-schema.ts';
import type { MarkedSchema } from './fields/build-marked-schema.ts';
import { collectFileFields } from './fields/collect-file-fields.ts';
import { findFileIssue } from './fields/find-file-issue.ts';
import { createHeldFiles } from './life/create-held-files.ts';
import type { HeldFile } from './life/create-held-files.ts';
import { fitUpload } from './life/fit-upload.ts';
import { isOwnUpload } from './life/is-own-upload.ts';
import { pickMediaType } from './life/pick-media-type.ts';
import { runCleanUp } from './life/run-clean-up.ts';
import { writeGiven } from './life/write-given.ts';
import { writeSaved } from './life/write-saved.ts';
import { buildOpenFile } from './operations/build-open-file.ts';
import { buildUploadFile } from './operations/build-upload-file.ts';
import type { ExpectedUpload } from './operations/build-upload-file.ts';
import { FILES_MIGRATIONS } from './schema/files-migrations.ts';
import { FILES_PROJECTION } from './state/files-projection.ts';
import { findOwningThread } from './state/find-owning-thread.ts';
import { probeCanOpen } from './state/probe-can-open.ts';
import type { OpenRules } from './state/probe-can-open.ts';
import { readSavedFile } from './state/read-saved-file.ts';
import type { SavedFile } from './state/read-saved-file.ts';
import type {
  FileAsker,
  FileRead,
  FileStorage,
  FilesScope,
  FilesTables,
  FilesWeb,
  GiveFiles,
  GiveMarkedFiles,
  GiveRefusal,
  GiveRequest,
  ThreadFiles,
  UploadRule,
} from './types.ts';

export interface FilesOptions extends OpenRules {
  readonly storage: FileStorage;

  // What a client may upload; nothing when empty.
  readonly uploads: readonly UploadRule[];
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
export type FilesOperations = {
  readonly 'files.upload': ReturnType<typeof buildUploadFile>;
  readonly 'files.open': ReturnType<typeof buildOpenFile>;
};

type FilesOwner = Feature<FilesScope, FilesOperations>;

interface CardFacts {
  readonly name: string;
  readonly type: string;
}

export interface FilesService extends Service<typeof FILES_SERVICE, FilesOwner> {
  readonly owner: FilesOwner;

  // For whatever delivers a message, which hands its files on in the same transaction.
  readonly give: GiveFiles;

  // The same, for a message whose schema marks its files.
  readonly giveMarked: GiveMarkedFiles;

  // For the agent and the tool surface, which read a thread's files.
  readonly readThreadFile: ThreadFiles;

  // For the web surface.
  readonly web: FilesWeb;

  // For the host plan, so a card names the file it shows.
  readonly readFileFacts: WiredReadPort<[file: SubjectRef], CardFacts | null>;
}

interface StoredBytes {
  readonly bytes: Uint8Array;
  readonly mediaType: string;
  readonly durationMs: number | null;
}

const CLEAN_UP_EVERY_MS = 10 * 60 * 1000;
const CLEAN_UP_BACK_OFF_MS = 10_000;

// The files service: it seals each file under a key of its own, notes it before its bytes are
// stored, opens it only to whom it belongs, and removes what was forgotten or never saved.
export function createFilesService(options: FilesOptions): FilesService {
  const storage = options.storage;
  const heldFiles = createHeldFiles();

  const uploadLimits = {
    uploads: options.uploads,
    picture: {
      longEdge: PICTURE_LONG_EDGE,
      maxBytes: STORED_PICTURE_MAX_BYTES,
    },
  };

  // The staged files whose bytes are being put. Each joins as a write transaction commits, and the
  // clean-up drops a file only in a write transaction that finds it absent, so a put never outlives
  // the note of its file.
  const writing = new Set<string>();

  // Leaves the set in the same step that marks the bytes stored, so the clean-up never sees between.
  // An upload takes the facts of what was stored only then, so one whose put fails still waits for
  // the bytes it said.
  const writeSealed = async (fileID: string, key: Uint8Array, stored: StoredBytes) => {
    try {
      await storage.write(fileID, sealBytes(key, stored.bytes, ['file', fileID]));

      const held = heldFiles.get(fileID);

      if (held !== undefined && !held.isStored) {
        heldFiles.set(fileID, {
          ...held,
          mediaType: stored.mediaType,
          bytes: stored.bytes.byteLength,
          durationMs: stored.durationMs,
          isStored: true,
        });
      }
    } finally {
      writing.delete(fileID);
    }
  };

  const kit = defineFeature<FilesTables>()({
    name: FILES_SERVICE,
    subjects: { file: { shortIDPrefix: 'fle' }, bytes: { shortIDPrefix: 'fby' } },
    migrations: FILES_MIGRATIONS,
  });

  const running: { context: ServiceContext | null } = { context: null };

  const readContext = (): ServiceContext => {
    if (running.context === null) {
      throw new Error('the files service is not running');
    }

    return running.context;
  };

  const expectUpload = (fileID: string, upload: ExpectedUpload) => {
    heldFiles.set(fileID, {
      ...upload,
      ruleType: upload.mediaType,
      key: createContentKey(),
      durationMs: null,
      isUpload: true,
      isStored: false,
    });
  };

  // Held as the note commits, so the clean-up never finds one without the other.
  const writeStaged = kit.port(async (tx, held: HeldFile) => {
    const fileID = tx.newID();

    await tx.append({
      kind: FILE_KINDS.staged,
      subject: { type: BYTES_SUBJECT_TYPE, id: fileID },
      clear: { atMs: tx.nowMs },
    });

    tx.afterCommit(() => {
      heldFiles.set(fileID, held);
      writing.add(fileID);
    });

    return fileID;
  });

  // An upload's bytes go only to a file still staged, still held as the send found it, and whose
  // bytes nobody else is putting. A send of bytes that don't fit drops the upload under the same
  // check, in its own write transaction, so it never drops one another send has started to put.
  const writeUploadStart = kit.port(
    async (tx, fileID: string, held: HeldFile, isFitted: boolean) => {
      const row = await tx.db
        .selectFrom('files_files')
        .select('state')
        .where('file_id', '=', fileID)
        .executeTakeFirst();

      if (row?.state !== 'staged' || writing.has(fileID) || heldFiles.get(fileID) !== held) {
        return false;
      }

      tx.afterCommit(() => {
        if (isFitted) {
          writing.add(fileID);
        } else {
          heldFiles.delete(fileID);
        }
      });

      return isFitted;
    },
  );

  const readSaved = kit.readPort(readSavedFile);

  // The user, or the thread the file was made in or given to. A feature asks for whoever it works
  // for, never in its own name.
  const readForAsker = kit.readPort(
    async (tx, fileID: string, asker: FileAsker): Promise<SavedFile | null> => {
      const canOpen = await probeCanOpen(tx, options, fileID, {
        kind: 'action',
        action: asker.action,
      });

      return canOpen ? readSavedFile(tx, fileID) : null;
    },
  );

  const readForThread = kit.readPort(async (tx, threadID: string, fileID: string) => {
    const canOpen = await probeCanOpen(tx, options, fileID, { kind: 'thread', threadID });

    return canOpen ? readSavedFile(tx, fileID) : null;
  });

  // The file may be forgotten while its bytes come, so it is looked up again once they are here.
  const readContents = async (saved: SavedFile): Promise<FileRead> => {
    const fileID = saved.info.id;

    const sealed = await storage.read(fileID);

    const isStillSaved = await readContext().read(
      async (tx) => (await readSaved(tx.wired, fileID)) !== null,
    );

    // No bytes means they were removed since, such as after this store was copied. It isn't damage.
    if (!isStillSaved || sealed === null) {
      return { kind: 'missing' };
    }

    try {
      return {
        kind: 'read',
        file: saved.info,
        bytes: unsealBytes(saved.key, sealed, ['file', fileID]),
      };
    } catch {
      return { kind: 'damaged', detail: `the stored bytes of ${saved.info.name} don't open` };
    }
  };

  const ports: FilesPorts = {
    stage: async (file, asker) => {
      // The caller may still change its buffer, even grow it, while the write below waits, so the
      // size recorded and the bytes sealed both come from this one copy.
      const bytes = new Uint8Array(file.bytes);

      const key = createContentKey();
      const mediaType = pickMediaType(file.mediaType);

      // A feature's file stays whole, and a recording's bytes give its type and length when they
      // can. Any other type is taken at its word.
      const audio = isAudioReadableType(mediaType) ? findAudioInfo(bytes) : null;

      const held: HeldFile = {
        key,
        name: file.name,
        mediaType: audio?.mediaType ?? mediaType,
        ruleType: audio?.mediaType ?? mediaType,
        bytes: bytes.byteLength,
        durationMs: audio?.durationMs ?? null,
        action: asker === undefined ? null : asker.action,
        isUpload: false,
        isStored: true,
      };

      const fileID = await readContext().write((tx) => writeStaged(tx.wired, held));

      try {
        await writeSealed(fileID, key, { ...held, bytes });
      } catch (error) {
        heldFiles.delete(fileID);
        throw error;
      }

      return { staged: fileID };
    },
    save: kit.port(async (tx, feature, staged, saveOptions) => {
      const held = heldFiles.get(staged.staged);
      const owner = findOwningThread(held?.action?.cause ?? [], options.threadType);

      const saved =
        held === undefined
          ? null
          : await writeSaved(tx, heldFiles, {
              fileID: staged.staged,
              held,
              feature,
              copies: saveOptions.copies,
              threadIDs: owner === null ? [] : [owner],
            });

      if (saved === null) {
        throw new Error(
          'the staged file is gone: save it within the hour, in the same run of nixie',
        );
      }

      return saved;
    }),
    readInfo: async (context, fileID) => {
      const saved = await context.read((tx) => readForAsker(tx.wired, fileID, context));

      return saved?.info ?? null;
    },
    readBytes: async (context, fileID) => {
      const saved = await context.read((tx) => readForAsker(tx.wired, fileID, context));

      return saved === null ? { kind: 'missing' } : readContents(saved);
    },
  };

  // By the schema of each operation's input and each message, which never change while nixie runs.
  const marked = new WeakMap<z.ZodType, MarkedSchema>();

  const readMarkedSchema = (schema: z.ZodType): MarkedSchema => {
    const known = marked.get(schema) ?? buildMarkedSchema(schema);

    marked.set(schema, known);

    return known;
  };

  const give = kit.port(async (tx, request: GiveRequest) => {
    const refused = await writeGiven(tx, heldFiles, options, request);

    // Nothing was given, even when an earlier file of the same message was.
    return refused === null ? null : declined<GiveRefusal | null>(refused);
  });

  const readThreadFile: ThreadFiles = {
    readInfo: async (threadID, fileID, wired) => {
      const saved =
        wired === undefined
          ? await readContext().read((tx) => readForThread(tx.wired, threadID, fileID))
          : await readForThread(wired, threadID, fileID);

      return saved?.info ?? null;
    },
    readBytes: async (threadID, fileID) => {
      const saved = await readContext().read((tx) => readForThread(tx.wired, threadID, fileID));

      return saved === null ? { kind: 'missing' } : readContents(saved);
    },
  };

  const web: FilesWeb = {
    writeUpload: async (fileID, bytes) => {
      const held = heldFiles.get(fileID);

      if (held === undefined || !held.isUpload || held.isStored) {
        return { kind: 'no-upload' };
      }

      // Before the bytes are marked as coming, so a refusal leaves the clean-up a file to drop.
      const fitted = await fitUpload(held, bytes, uploadLimits);

      const isStarted = await readContext().write((tx) =>
        writeUploadStart(tx.wired, fileID, held, fitted.kind === 'fitted'),
      );

      if (fitted.kind !== 'fitted') {
        return fitted;
      }

      if (!isStarted) {
        return { kind: 'no-upload' };
      }

      await writeSealed(fileID, held.key, fitted);

      return { kind: 'stored' };
    },
    readOpened: async (fileID) => {
      const saved = await readContext().read((tx) => readSaved(tx.wired, fileID));

      return saved === null ? { kind: 'missing' } : readContents(saved);
    },
  };

  return {
    key: FILES_SERVICE,

    // Holds each field.file() of any input to its types and size, and to what the asker may open.
    checkInput: async (input) => {
      const tx = input.tx;
      const issues: InvalidInput[] = [];

      for (const found of collectFileFields(readMarkedSchema(input.schema), input.value)) {
        const held = heldFiles.get(found.fileID);

        const saved = await readForAsker(tx.wired, found.fileID, tx);

        const info = held !== undefined && isOwnUpload(held, tx.action) ? held : saved?.info;
        const message = findFileIssue(found, info ?? null);

        if (message !== null) {
          issues.push({ kind: 'invalid', path: found.path, message });
        }
      }

      return issues;
    },
    owner: kit.feature({
      operations: {
        'files.upload': kit.operation(
          buildUploadFile({ uploads: options.uploads, expect: expectUpload }),
        ),
        'files.open': kit.operation(buildOpenFile(options)),
      },
      projections: [kit.projection(FILES_PROJECTION)],
    }),
    give,
    giveMarked: (wired, request) => {
      const found = collectFileFields(readMarkedSchema(request.schema), request.value);

      return found.length === 0
        ? Promise.resolve(null)
        : give(wired, {
            fileIDs: found.map((entry) => entry.fileID),
            threadID: request.threadID,
            message: request.message,
            from: request.from,
          });
    },
    readThreadFile,
    web,

    // An upload is saved only as the message that holds it is delivered, so the card of that message
    // names it from what the upload said.
    readFileFacts: kit.readPort(async (tx, file: SubjectRef) => {
      const held = file.type === FILE_SUBJECT_TYPE ? heldFiles.get(file.id) : undefined;

      if (held?.isUpload === true) {
        return { name: held.name, type: held.mediaType };
      }

      const saved = file.type === FILE_SUBJECT_TYPE ? await readSavedFile(tx, file.id) : null;

      return saved === null ? null : { name: saved.info.name, type: saved.info.mediaType };
    }),
    start: (uses, context) => {
      running.context = context;

      const releases = uses.map((installed) => readAttachable(installed)[attachKey](ports));

      const cleanUp = kit.worker({
        name: 'clean-up',
        everyMs: CLEAN_UP_EVERY_MS,
        backOffMs: CLEAN_UP_BACK_OFF_MS,

        // A drop, a forget or a staged file that waited too long commits on the bytes or the file,
        // and the bytes go soon after, even while nixie is held.
        wakesOn: { subjectTypes: [BYTES_SUBJECT_TYPE, FILE_SUBJECT_TYPE] },
        runsWhileHeld: true,
        work: async (ctx) => {
          const nextAtMs = await runCleanUp({
            storage,
            heldFiles,
            writing,
            nowMs: ctx.atMs,
            read: ctx.read,
            write: ctx.write,
          });

          return { nextAtMs };
        },
      });

      return {
        workers: [cleanUp],
        stop: () => {
          for (const release of releases) {
            release();
          }

          running.context = null;

          return Promise.resolve([]);
        },
      };
    },
  };
}
