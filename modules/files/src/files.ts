import { createContentKey, sealBytes, unsealBytes } from '@heynixie/events';
import { declined, defineFeature } from '@heynixie/kernel';
import type { Feature, InvalidInput, Service, ServiceContext, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { attachKey, readAttachable } from './attach-key.ts';
import type { FilesPorts } from './attach-key.ts';
import { BYTES_SUBJECT_TYPE, FILES_SERVICE, FILE_KINDS } from './constants.ts';
import { collectFileFields } from './fields/collect-file-fields.ts';
import { findFileIssue } from './fields/find-file-issue.ts';
import { FILES_MIGRATIONS } from './files-migrations.ts';
import { createHeldFiles } from './life/create-held-files.ts';
import type { HeldFile } from './life/create-held-files.ts';
import { isOwnUpload } from './life/is-own-upload.ts';
import { isPictureType } from './life/is-picture-type.ts';
import { pickMediaType } from './life/pick-media-type.ts';
import { runCleanUp } from './life/run-clean-up.ts';
import { writeGiven } from './life/write-given.ts';
import { writeKept } from './life/write-kept.ts';
import { buildForgetFile } from './operations/build-forget-file.ts';
import { buildOpenFile } from './operations/build-open-file.ts';
import { buildUploadFile } from './operations/build-upload-file.ts';
import { collectThreads } from './state/collect-threads.ts';
import { FILES_PROJECTION } from './state/files-projection.ts';
import { probeCanOpen } from './state/probe-can-open.ts';
import type { OpenRules } from './state/probe-can-open.ts';
import { readKeptFile } from './state/read-kept-file.ts';
import type { KeptFile } from './state/read-kept-file.ts';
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
  readonly 'files.forget': ReturnType<typeof buildForgetFile>;
};

type FilesOwner = Feature<FilesScope, FilesOperations>;

export interface FilesService extends Service<typeof FILES_SERVICE, FilesOwner> {
  readonly owner: FilesOwner;

  // For the threads service, which hands files on with a message.
  readonly give: GiveFiles;

  // For the agent, which shows a thread its pictures.
  readonly ofThread: ThreadFiles;

  // For the web surface.
  readonly web: FilesWeb;
}

const CLEAN_UP_EVERY_MS = 10 * 60 * 1000;
const CLEAN_UP_BACK_OFF_MS = 10_000;

interface ClaimedUpload {
  readonly feature: string;
  readonly fileID: string;
  readonly action: FileAsker['action'];
  readonly copies: readonly SubjectRef[];
}

// The files service: it seals each file under a key of its own, notes it before its bytes are
// stored, opens it only to whom it belongs, and removes what was forgotten or never kept.
export function files(options: FilesOptions): FilesService {
  const storage = options.storage;
  const heldFiles = createHeldFiles();

  const kit = defineFeature<FilesTables>()({
    name: FILES_SERVICE,
    subjects: { file: { shortIDPrefix: 'f' }, bytes: {} },
    migrations: FILES_MIGRATIONS,
  });

  const running: { context: ServiceContext | null } = { context: null };

  const readContext = (): ServiceContext => {
    if (running.context === null) {
      throw new Error('the files service is not running');
    }

    return running.context;
  };

  const expectFile = (fileID: string, held: Omit<HeldFile, 'key' | 'isUpload' | 'isStored'>) => {
    heldFiles.set(fileID, { ...held, key: createContentKey(), isUpload: true, isStored: false });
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
    });

    return fileID;
  });

  const readKept = kit.readPort(readKeptFile);

  // The user, or a thread the file was made in or given to. A feature asks for whoever it works for,
  // never in its own name.
  const readForAsker = kit.readPort(
    async (tx, fileID: string, asker: FileAsker): Promise<KeptFile | null> => {
      const canOpen = await probeCanOpen(tx, options, fileID, {
        kind: 'action',
        action: asker.action,
      });

      return canOpen ? readKeptFile(tx, fileID) : null;
    },
  );

  const readForThread = kit.readPort(async (tx, threadID: string, fileID: string) => {
    const canOpen = await probeCanOpen(tx, options, fileID, { kind: 'thread', threadID });

    return canOpen ? readKeptFile(tx, fileID) : null;
  });

  // The file may be forgotten while its bytes come, so it is looked up again once they are here.
  const readContents = async (kept: KeptFile): Promise<FileRead> => {
    const fileID = kept.info.id;

    const sealed = await storage.read(fileID);

    const isStillKept = await readContext().read(
      async (tx) => (await readKept(tx.wired, fileID)) !== null,
    );

    // No bytes means they were removed since, such as after this store was copied. It isn't damage.
    if (!isStillKept || sealed === null) {
      return { kind: 'missing' };
    }

    try {
      return {
        kind: 'read',
        file: kept.info,
        bytes: unsealBytes(kept.key, sealed, ['file', fileID]),
      };
    } catch {
      return { kind: 'damaged', detail: `the stored bytes of ${kept.info.name} don't open` };
    }
  };

  const ports: FilesPorts = {
    stage: async (file, asker) => {
      const key = createContentKey();

      const held: HeldFile = {
        key,
        name: file.name,
        mediaType: pickMediaType(file.mediaType),
        bytes: file.bytes.byteLength,
        durationMs: file.durationMs ?? null,
        action: asker === undefined ? null : asker.action,
        isUpload: false,
        isStored: true,
      };

      const fileID = await readContext().write((tx) => writeStaged(tx.wired, held));

      try {
        await storage.write(fileID, sealBytes(key, file.bytes, ['file', fileID]));
      } catch (error) {
        heldFiles.delete(fileID);
        throw error;
      }

      return { staged: fileID };
    },
    keep: kit.port(async (tx, feature, staged, keepOptions): Promise<FileInfo> => {
      const held = heldFiles.get(staged.staged);

      const kept =
        held === undefined
          ? null
          : await writeKept(tx, heldFiles, {
              fileID: staged.staged,
              held,
              feature,
              copies: keepOptions.copies,
              threadIDs: collectThreads(held.action?.cause ?? [], options.threadType),
            });

      if (kept === null) {
        throw new Error(
          'the staged file is gone: keep it within the hour, in the same run of nixie',
        );
      }

      return kept;
    }),
    keepUpload: (from, feature, fileID, keepOptions) =>
      keepUploaded(from.wired, {
        feature,
        fileID,
        action: from.action,
        copies: keepOptions.copies,
      }),
    readInfo: async (tx, fileID) => {
      const kept = await readForAsker(tx.wired, fileID, tx);

      return kept?.info ?? null;
    },
    readBytes: async (context, fileID) => {
      const kept = await context.read((tx) => readForAsker(tx.wired, fileID, context));

      return kept === null ? { kind: 'missing' } : readContents(kept);
    },
    readIssues: async (tx, schema, input) => {
      const issues: InvalidInput[] = [];

      for (const found of collectFileFields(toMarkedSchema(schema), input)) {
        const held = heldFiles.get(found.fileID);

        const kept = await readForAsker(tx.wired, found.fileID, tx);

        const info =
          held !== undefined && isOwnUpload(held, tx.action)
            ? { ...held, id: found.fileID }
            : (kept?.info ?? null);

        const message = findFileIssue(found, info);

        if (message !== null) {
          issues.push({ kind: 'invalid', path: found.path, message });
        }
      }

      return issues;
    },
  };

  const keepUploaded = kit.port((tx, upload: ClaimedUpload) => {
    const held = heldFiles.get(upload.fileID);

    return held !== undefined && isOwnUpload(held, upload.action)
      ? writeKept(tx, heldFiles, {
          fileID: upload.fileID,
          held,
          feature: upload.feature,
          copies: upload.copies,
          threadIDs: collectThreads(upload.action.cause, options.threadType),
        })
      : Promise.resolve(null);
  });

  return {
    key: FILES_SERVICE,
    owner: kit.feature({
      operations: {
        'files.upload': kit.operation(
          buildUploadFile({ uploads: options.uploads, expect: expectFile }),
        ),
        'files.open': kit.operation(buildOpenFile(options)),
        'files.forget': kit.operation(buildForgetFile(options)),
      },
      projections: [kit.projection(FILES_PROJECTION)],
    }),
    give: kit.port(async (tx, request) => {
      const refused = await writeGiven(tx, heldFiles, options, request);

      // Nothing was given, even when an earlier file of the same message was.
      return refused === null ? null : declined<GiveRefusal | null>(refused);
    }),
    ofThread: {
      readInfo: async (threadID, fileID) => {
        const kept = await readContext().read((tx) => readForThread(tx.wired, threadID, fileID));

        return kept?.info ?? null;
      },
      readBytes: async (threadID, fileID) => {
        const kept = await readContext().read((tx) => readForThread(tx.wired, threadID, fileID));

        return kept === null ? { kind: 'missing' } : readContents(kept);
      },
    },
    web: {
      writeUpload: async (fileID, bytes) => {
        const held = heldFiles.get(fileID);

        if (held === undefined || !held.isUpload || held.isStored) {
          return 'refused';
        }

        if (bytes.byteLength !== held.bytes || !isPictureType(held.mediaType, bytes)) {
          heldFiles.delete(fileID);

          return 'refused';
        }

        await storage.write(fileID, sealBytes(held.key, bytes, ['file', fileID]));

        heldFiles.set(fileID, { ...held, isStored: true });

        return 'stored';
      },
      readOpened: async (fileID) => {
        const kept = await readContext().read((tx) => readKept(tx.wired, fileID));

        return kept === null ? { kind: 'missing' } : readContents(kept);
      },
    },
    start: (uses, context) => {
      running.context = context;

      const releases = uses.map((installed) => readAttachable(installed)[attachKey](ports));

      const cleanUp = kit.worker({
        name: 'clean-up',
        everyMs: CLEAN_UP_EVERY_MS,
        backOffMs: CLEAN_UP_BACK_OFF_MS,

        // A forget commits the note, and the bytes go soon after, even while nixie is paused.
        wakesOnCommit: true,
        runsWhileHeld: true,
        work: async (ctx) => {
          const nextAtMs = await runCleanUp({
            storage,
            heldFiles,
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

function toMarkedSchema(schema: z.ZodType): unknown {
  return z.toJSONSchema(schema, { unrepresentable: 'any' });
}
