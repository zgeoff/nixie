import { createContentKey, sealBytes, unsealBytes } from '@heynixie/events';
import { declined, defineFeature } from '@heynixie/kernel';
import type { Feature, Service, ServiceContext, SubjectRef, WiredReadPort } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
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
import { collectFileFields } from './fields/collect-file-fields.ts';
import { makeCheckInputFiles } from './fields/make-check-input-files.ts';
import { pickInfo } from './fields/pick-info.ts';
import { createHeldFiles } from './life/create-held-files.ts';
import type { HeldFile } from './life/create-held-files.ts';
import { fitFileName } from './life/fit-file-name.ts';
import { fitUpload } from './life/fit-upload.ts';
import { pickMediaType } from './life/pick-media-type.ts';
import { runCleanUp } from './life/run-clean-up.ts';
import { writeGiven } from './life/write-given.ts';
import { writeSaved } from './life/write-saved.ts';
import { buildListFiles } from './operations/build-list-files.ts';
import { buildLookAtFile } from './operations/build-look-at-file.ts';
import { buildOpenFile } from './operations/build-open-file.ts';
import { buildUploadFile } from './operations/build-upload-file.ts';
import type { ExpectedUpload } from './operations/build-upload-file.ts';
import { encodeThumbnail } from './pictures/encode-thumbnail.ts';
import { fitPicture } from './pictures/fit-picture.ts';
import { probeIsPicture } from './pictures/probe-is-picture.ts';
import { readFittingUpload } from './pictures/read-fitting-upload.ts';
import { FILES_MIGRATIONS } from './schema/files-migrations.ts';
import { FILES_PROJECTION } from './state/files-projection.ts';
import { findOwningThread } from './state/find-owning-thread.ts';
import type { OpenRules } from './state/probe-can-open.ts';
import { readKeptFileIDs } from './state/read-kept-file-ids.ts';
import type { KeptAsked } from './state/read-kept-file-ids.ts';
import { readMadeWith } from './state/read-made-with.ts';
import { readOpenFile } from './state/read-open-file.ts';
import { readSavedFile } from './state/read-saved-file.ts';
import type { DamagedRecord, SavedFile } from './state/read-saved-file.ts';
import type {
  FileAsker,
  FileInfo,
  FileRead,
  FileStorage,
  FilesScope,
  FilesTables,
  FilesWeb,
  GiveFiles,
  GiveRefusal,
  GivenFiles,
  ThreadFiles,
  UploadRule,
} from './types.ts';

export interface FilesOptions extends OpenRules {
  // null keeps no file: staging one throws, no client uploads one, and none is ever read.
  readonly storage: FileStorage | null;

  // What a client may upload; nothing when empty.
  readonly uploads: readonly UploadRule[];

  // Cuts every secret nixie knows out of the bytes of a file that a feature stages.
  readonly scrubBytes: (bytes: Uint8Array) => Uint8Array;

  // What an uploaded picture is shrunk to. 1568 pixels on the longer side and 5 MiB, when left out.
  readonly picture?: { readonly longEdge: number; readonly maxBytes: number };
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
export type FilesOperations = {
  readonly 'files.upload': ReturnType<typeof buildUploadFile>;
  readonly 'files.open': ReturnType<typeof buildOpenFile>;
  readonly 'files.look': ReturnType<typeof buildLookAtFile>;
  readonly 'files.list': ReturnType<typeof buildListFiles>;
};

type FilesOwner = Feature<FilesScope, FilesOperations>;

interface CardFacts {
  readonly name: string;
  readonly type: string;
}

export interface FilesService extends Service<typeof FILES_SERVICE, FilesOwner> {
  readonly owner: FilesOwner;

  // For whatever delivers a message, which hands on the files that the message's schema marks, in the
  // same transaction.
  readonly give: GiveFiles;

  // For the agent and the tool surface, which read a thread's files.
  readonly readThreadFile: ThreadFiles;

  // For the web surface.
  readonly web: FilesWeb;

  // For the host plan, so a card names the file it shows.
  readonly readFileFacts: WiredReadPort<[file: SubjectRef], CardFacts | null>;

  // For a backup's check, which asks about the moment its copy was made: the ID of every file saved
  // before then and still kept.
  readonly listKept: WiredReadPort<[asked: KeptAsked], readonly string[]>;
}

interface StoredBytes {
  readonly name: string;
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

  // Called before a file is noted, so a nixie that keeps none notes none.
  const getStorage = () => {
    invariant(storage !== null, 'this nixie keeps no files');

    return storage;
  };

  const uploads = storage === null ? [] : options.uploads;

  const uploadLimits = {
    uploads,
    picture: options.picture ?? {
      longEdge: PICTURE_LONG_EDGE,
      maxBytes: STORED_PICTURE_MAX_BYTES,
    },
  };

  // The staged files whose bytes are being put. Each joins as a write transaction commits, and the
  // clean-up drops a file only in a write transaction that finds it absent, so a put never outlives
  // the note of its file.
  const writing = new Set<string>();

  // Leaves the set in the same step that marks the bytes stored, so the clean-up never sees between.
  // An upload takes its name and the facts of what was stored only then, so one whose put fails still
  // waits for the bytes it said.
  const writeSealed = async (fileID: string, key: Uint8Array, stored: StoredBytes) => {
    const place = getStorage();

    try {
      await place.write(fileID, sealBytes(key, stored.bytes, ['file', fileID]));

      const held = heldFiles.get(fileID);

      if (held !== undefined && !held.isStored) {
        heldFiles.set(fileID, {
          ...held,
          name: stored.name,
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
    subjects: {
      file: { shortIDPrefix: 'fle', forget: 'plain' },
      bytes: { shortIDPrefix: 'fby', forget: 'plain' },
    },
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
      name: fitFileName(''),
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
  const readForAsker = kit.readPort((tx, fileID: string, asker: FileAsker) =>
    readOpenFile(tx, options, fileID, { kind: 'action', action: asker.action }),
  );

  const readForThread = kit.readPort((tx, threadID: string, fileID: string) =>
    readOpenFile(tx, options, fileID, { kind: 'thread', threadID }),
  );

  const readForFeature = kit.readPort((tx, feature: string, fileID: string) =>
    readOpenFile(tx, options, fileID, { kind: 'feature', name: feature }),
  );

  // Opens the bytes of a file and turns them into what was asked for. The file may be forgotten at any
  // point of that, so it is looked up again at the end, whatever came of it.
  const readContents = async <T>(
    saved: SavedFile | DamagedRecord | null,
    convert: (file: FileInfo, bytes: Uint8Array<ArrayBuffer>) => Promise<T> | T,
  ): Promise<T | DamagedRecord | { readonly kind: 'missing' }> => {
    if (saved?.kind !== 'saved') {
      return saved ?? { kind: 'missing' };
    }

    const fileID = saved.info.id;
    const sealed = storage === null ? null : await storage.read(fileID);

    // No bytes means they were removed since, such as after this store was copied. It isn't damage.
    if (sealed === null) {
      return { kind: 'missing' };
    }

    const bytes = unsealSaved(saved, sealed);

    const converted: T | DamagedRecord =
      bytes === null
        ? { kind: 'damaged', detail: `the stored bytes of ${saved.info.name} don't open` }
        : await convert(saved.info, bytes);

    const isGone = await readContext().read(
      async (tx) => (await readSaved(tx.wired, fileID)) === null,
    );

    return isGone ? { kind: 'missing' } : converted;
  };

  const ports: FilesPorts = {
    stage: async (file, asker) => {
      getStorage();

      // The caller may still change its buffer, even grow it, while the write below waits, so the
      // size recorded and the bytes sealed both come from this one copy.
      const given = new Uint8Array(file.bytes);

      const key = createContentKey();
      const mediaType = pickMediaType(file.mediaType);

      // A cut in a picture breaks it, and its compressed bytes can hold a short secret by chance.
      const isWhole = await probeIsPicture(mediaType, given);

      const bytes = isWhole ? given : options.scrubBytes(given);

      // A feature's file stays whole, and a recording's bytes give its type and length when they
      // can. Any other type is taken at its word.
      const audio = isAudioReadableType(mediaType) ? findAudioInfo(bytes) : null;

      const held: HeldFile = {
        key,
        name: fitFileName(file.name),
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
              madeWith: saveOptions.madeWith,
              threadIDs: owner === null ? [] : [owner],
              isShared: saveOptions.isShared,
              isListed: saveOptions.isListed,
            });

      if (saved === null) {
        throw new Error(
          'the staged file is gone: save it within the hour, in the same run of nixie',
        );
      }

      return saved;
    }),
    readInfo: async (from, fileID) => {
      const saved =
        'wired' in from
          ? await readForAsker(from.wired, fileID, from)
          : await from.read((tx) => readForAsker(tx.wired, fileID, from));

      return pickInfo(saved);
    },
    readBytes: async (context, fileID) => {
      const saved = await context.read((tx) => readForAsker(tx.wired, fileID, context));

      return readContents(saved, toFileRead);
    },
    readOwn: async (context, feature, fileID) => {
      const saved = await context.read((tx) => readForFeature(tx.wired, feature, fileID));

      return readContents(saved, toFileRead);
    },
    readMadeWith: kit.readPort(readMadeWith),
  };

  const checkInputFiles = makeCheckInputFiles({ heldFiles, readForAsker, readSaved });

  const giveFiles = kit.port(async (tx, request: GivenFiles) => {
    const refused = await writeGiven(tx, heldFiles, options, request);

    // Nothing was given, even when an earlier file of the same message was.
    return refused === null ? null : declined<GiveRefusal | null>(refused);
  });

  const readThreadFile: ThreadFiles = {
    subjectType: FILE_SUBJECT_TYPE,
    readInfo: async (threadID, fileID, wired) => {
      const saved =
        wired === undefined
          ? await readContext().read((tx) => readForThread(tx.wired, threadID, fileID))
          : await readForThread(wired, threadID, fileID);

      return pickInfo(saved);
    },
    readBytes: async (threadID, fileID) => {
      const saved = await readContext().read((tx) => readForThread(tx.wired, threadID, fileID));

      return readContents(saved, toFileRead);
    },
    readPicture: async (threadID, fileID, fit) => {
      const saved = await readContext().read((tx) => readForThread(tx.wired, threadID, fileID));

      return readContents(saved, async (file, bytes) => {
        const asStored =
          saved?.kind === 'saved' && saved.isUpload
            ? await readFittingUpload(bytes, file.mediaType, fit)
            : null;

        return asStored ?? fitPicture(bytes, fit);
      });
    },
  };

  const web: FilesWeb = {
    operations: { upload: 'files.upload', open: 'files.open' },
    writeUpload: async (fileID, upload) => {
      const held = heldFiles.get(fileID);

      if (held === undefined || !held.isUpload || held.isStored) {
        return { kind: 'no-upload' };
      }

      // Before the bytes are marked as coming, so a refusal leaves the clean-up a file to drop.
      const fitted = await fitUpload(held, upload.bytes, uploadLimits);

      const isStarted = await readContext().write((tx) =>
        writeUploadStart(tx.wired, fileID, held, fitted.kind === 'fitted'),
      );

      if (fitted.kind !== 'fitted') {
        return fitted;
      }

      if (!isStarted) {
        return { kind: 'no-upload' };
      }

      await writeSealed(fileID, held.key, { ...fitted, name: fitFileName(upload.name) });

      return { kind: 'stored' };
    },
    readOpened: async (fileID) => {
      const saved = await readContext().read((tx) => readSaved(tx.wired, fileID));

      return readContents(saved, toFileRead);
    },
    readThumbnail: async (fileID) => {
      const saved = await readContext().read((tx) => readSaved(tx.wired, fileID));

      if (saved?.kind === 'saved' && !saved.info.mediaType.startsWith('image/')) {
        return { kind: 'no-thumbnail' };
      }

      return readContents(saved, async (file, bytes) => {
        const thumbnail = await encodeThumbnail(bytes);

        return thumbnail === null
          ? { kind: 'no-thumbnail' }
          : {
              kind: 'read',
              file: { ...file, mediaType: 'image/webp', bytes: thumbnail.byteLength },
              bytes: thumbnail,
            };
      });
    },
  };

  return {
    key: FILES_SERVICE,

    // Holds each field.file() of any input to its types and size, and to what the asker may open.
    checkInput: checkInputFiles,
    owner: kit.feature({
      about: 'look again at a picture, or closer at one part of it.',
      operations: {
        'files.upload': kit.operation(buildUploadFile({ uploads, expect: expectUpload })),
        'files.open': kit.operation(buildOpenFile(options)),
        'files.look': kit.operation(buildLookAtFile(options)),
        'files.list': kit.operation(buildListFiles()),
      },
      projections: [kit.projection(FILES_PROJECTION)],
    }),
    give: (wired, request) => {
      const found = collectFileFields(request.schema, request.value);

      return found.length === 0
        ? Promise.resolve(null)
        : giveFiles(wired, {
            fileIDs: found.filter((entry) => entry.isSure).map((entry) => entry.fileID),
            maybeFileIDs: found.filter((entry) => !entry.isSure).map((entry) => entry.fileID),
            threadID: request.threadID,
            message: request.message,
            from: request.from,
            ...(request.isPartial === true ? { isPartial: true } : {}),
          });
    },
    readThreadFile,
    web,

    // An upload is saved only as the message that holds it is delivered, so the card of that message
    // names it from what the upload said.
    readPrivateFiles: kit.readPort(async (tx, item: SubjectRef) => {
      const owner = item.type.split('.')[0] ?? item.type;

      const rows = await tx.db
        .selectFrom('files_files')
        .select('file_id')
        .where('made_with_type', '=', item.type)
        .where('made_with_id', '=', item.id)
        .where('feature', '=', owner)
        .where('is_listed', '=', 0)
        .execute();

      return rows.map((row) => ({ type: FILE_SUBJECT_TYPE, id: row.file_id }));
    }),
    readFileFacts: kit.readPort(async (tx, file: SubjectRef) => {
      const held = file.type === FILE_SUBJECT_TYPE ? heldFiles.get(file.id) : undefined;

      if (held?.isUpload === true) {
        return { name: held.name, type: held.mediaType };
      }

      const saved = file.type === FILE_SUBJECT_TYPE ? await readSavedFile(tx, file.id) : null;

      return saved?.kind === 'saved' ? { name: saved.info.name, type: saved.info.mediaType } : null;
    }),
    listKept: kit.readPort(readKeptFileIDs),
    start: (uses, context) => {
      running.context = context;

      const releases = uses.map((installed) => readAttachable(installed)[attachKey](ports));

      const workers =
        storage === null
          ? []
          : [
              kit.worker({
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
                    closing: ctx.closing,
                    read: ctx.read,
                    write: ctx.write,
                  });

                  return { nextAtMs };
                },
              }),
            ];

      return {
        workers,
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

function unsealSaved(saved: SavedFile, sealed: Uint8Array): Uint8Array<ArrayBuffer> | null {
  try {
    return unsealBytes(saved.key, sealed, ['file', saved.info.id]);
  } catch {
    return null;
  }
}

function toFileRead(file: FileInfo, bytes: Uint8Array<ArrayBuffer>): FileRead {
  return { kind: 'read', file, bytes };
}
