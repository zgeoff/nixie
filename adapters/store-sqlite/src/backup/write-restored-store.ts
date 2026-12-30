import { existsSync, lstatSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { EVENTS_OWNER, KEY_TABLES, openEventLog } from '@heynixie/events';
import { sql } from 'kysely';
import { match } from 'ts-pattern';
import { createFolderFlushed } from '../files-folder/create-folder-flushed.ts';
import type { KeptFile } from '../files-folder/list-missing-files.ts';
import { listMissingInFolder } from '../files-folder/list-missing-in-folder.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { openRootKeyRing } from '../opening/open-root-key-ring.ts';
import type { restoreStoreCopy } from '../restore-store-copy.ts';
import { COPY_FILES } from '../write-store-copy.ts';
import { checkLiveStore } from './check-live-store.ts';
import { RESTORE_STAGE_PREFIX } from './constants.ts';
import { formatStoreState } from './format-store-state.ts';
import { moveStoreAside } from './move-store-aside.ts';
import { readBackupDamage } from './read-backup-damage.ts';
import { readCopiedStore } from './read-copied-store.ts';
import { removeRestoreStages } from './remove-restore-stages.ts';
import type {
  BackupFiles,
  BackupRestoreRequest,
  RefusedRestore,
  RestoreWork,
  RestoredBackup,
} from './types.ts';

// Under the writer lock, so no start or backup meets a store part way through. A cut restore leaves
// the old store or the restored one, whole.
export async function writeRestoredStore(work: RestoreWork): Promise<RestoredBackup> {
  const request = work.request;
  const files = work.files;
  const storePath = work.lock.realPath;

  // Another restore may put a store in place or move it while this one waits for the lock, and
  // then the warning the user confirmed describes the wrong store.
  if (existsSync(request.dataPath) !== files.hasLive) {
    const change = files.hasLive
      ? `the store at ${request.dataPath} is gone`
      : `a store appeared at ${request.dataPath}`;

    return {
      kind: 'refused',
      reason: 'store-changed',
      detail: `${change} since the restore warned you; run the restore again to see what it does now`,
    };
  }

  removeRestoreStages(storePath, [files.from, request.filesDir, request.rootKeyPath]);

  // A damaged file can still join, and the store it makes doesn't start.
  const damaged = await readBackupDamage(files, request.dataPath);

  if (damaged !== null) {
    return damaged;
  }

  const kept = await readCopiedStore(files.backupData, request.listKeptFiles);

  if (kept.length > 0 && request.filesDir === null) {
    return {
      kind: 'refused',
      reason: 'no-files-dir',
      detail: `the store in ${files.from} keeps ${String(kept.length)} files in a folder, and NIXIE_FILES_DIR is unset; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then run the restore again`,
    };
  }

  const staging = mkdtempSync(`${storePath}${RESTORE_STAGE_PREFIX}`);

  try {
    return await writeJoinedStore(work, staging, kept);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

async function writeJoinedStore(
  work: RestoreWork,
  staging: string,
  kept: readonly KeptFile[],
): Promise<RestoredBackup> {
  const request = work.request;
  const steps = work.steps;
  const files = work.files;
  const storePath = work.lock.realPath;
  const restoring = join(staging, COPY_FILES.data);
  const live = files.hasLive ? await checkLiveStore(work) : null;

  if (live?.kind === 'refused') {
    return live;
  }

  // The last close removes the log, so a log left now belongs to another connection, and may
  // hold writes the store file lacks. The swap removes it, which would lose those writes.
  if (live?.kind === 'replaceable' && existsSync(`${storePath}-wal`)) {
    return {
      kind: 'refused',
      reason: 'store-open',
      detail: `another process has ${request.dataPath} open; close it, then run the restore again`,
    };
  }

  const joined = await steps.restoreCopy({
    dataPath: files.backupData,
    apartPath: files.backupKeys,
    apart: KEY_TABLES,
    storePath: restoring,
  });

  if (joined.kind === 'refused') {
    return {
      kind: 'refused',
      reason: joined.reason,
      detail: formatJoinRefusal(request, joined),
    };
  }

  const keyIssue = await readBackupKeyIssue(restoring, request);

  if (keyIssue !== null) {
    return keyIssue;
  }

  const filesIssue = await writeHeldFiles(work, kept);

  if (filesIssue !== null) {
    return filesIssue;
  }

  // A file that the backup lacks can still be whole at the destination.
  const report = await listMissingInFolder({
    filesDir: request.filesDir,
    listKept: () => Promise.resolve(kept),
  });

  const restored: RestoredBackup = { kind: 'restored', files: report };

  if (live?.kind === 'damaged') {
    const aside = moveStoreAside(storePath, request.clock.now(), () => {
      steps.moveStore(restoring, storePath);
    });

    work.progress.restored = restored;

    request.warn(
      `the store at ${request.dataPath} was damaged (${live.reason}), so the restore moved it to ${aside}. It can still hold your keys: once you no longer need it, delete it and any -wal and -shm file of the same name`,
    );

    return restored;
  }

  // SQLite would replay the old store's log into the restored file.
  rmSync(`${storePath}-wal`, { force: true });
  rmSync(`${storePath}-shm`, { force: true });

  steps.moveStore(restoring, storePath);

  work.progress.restored = restored;

  return restored;
}

type RestoreRefusal = Extract<Awaited<ReturnType<typeof restoreStoreCopy>>, { kind: 'refused' }>;

function formatJoinRefusal(request: BackupRestoreRequest, joined: RestoreRefusal): string {
  return match(joined.reason)
    .with(
      'no-mark',
      () =>
        `The data and keys don't have matching backup IDs. Use both files from the same backup. The store at ${request.dataPath} stays as it was`,
    )
    .with(
      'apart-incomplete',
      () =>
        `the backup's ${COPY_FILES.apart} doesn't hold as many keys as the backup recorded, so part of what it saved could never be read. The store at ${request.dataPath} stays as it was. Restore another backup`,
    )
    .with(
      'store-exists',
      () =>
        `a file appeared in the restore staging folder for ${request.dataPath}; run the restore again`,
    )
    .exhaustive();
}

async function readBackupKeyIssue(
  storePath: string,
  request: BackupRestoreRequest,
): Promise<RefusedRestore | null> {
  const root = request.rootKeyPath === null ? null : openRootKeyRing(request.rootKeyPath);

  if (root?.kind === 'refused') {
    return { kind: 'refused', reason: 'key', detail: root.detail };
  }

  const check = await readCopiedStore(storePath, (store) =>
    store.withReadTransaction(async (tx) => {
      const db = EVENTS_OWNER.toTables(tx);

      const found = await sql`SELECT 1 FROM sqlite_schema WHERE name = 'events_key_check'`.execute(
        db,
      );

      if (found.rows.length === 0) {
        return 'unbound';
      }

      if (root === null) {
        const row = await db
          .selectFrom('events_key_check')
          .select('id')
          .where('id', '=', 1)
          .executeTakeFirst();

        return row === undefined ? 'unbound' : 'present';
      }

      const log = openEventLog({
        keyRing: root.keyRing,
        ids: request.ids,
        projections: [],
        inMemory: [],
      });

      const checked = await log.checkKeyRing(tx);

      return checked.kind;
    }),
  );

  return match(check)
    .returnType<RefusedRestore | null>()
    .with('matched', 'present', () => null)
    .with('unbound', () => ({
      kind: 'refused',
      reason: 'key',
      detail: 'the backup is missing its root key check. Restore another backup',
    }))
    .with('mismatched', () => ({
      kind: 'refused',
      reason: 'key',
      detail:
        'the configured root key does not open this backup. Put the root key saved with this backup at NIXIE_ROOT_KEY_PATH, then run the restore again',
    }))
    .exhaustive();
}

async function writeHeldFiles(
  work: RestoreWork,
  kept: readonly KeptFile[],
): Promise<RefusedRestore | null> {
  const files = work.files;
  const request = work.request;

  if (files.filesCopy === null) {
    // nixie never makes the folder itself while it keeps files, and saves none without one.
    if (kept.length > 0 && request.filesDir !== null) {
      await createFolderFlushed(request.filesDir, writeFolderFlushed);
    }

    return null;
  }

  const source = files.filesCopy.from;
  const held = kept.filter((file) => probeIsWhole(source, file));

  const blocked = await readAttachmentConflict(files.filesCopy, held);

  if (blocked !== null) {
    return blocked;
  }

  const incomplete = await work.steps.writeMissingFiles(files.filesCopy, held);

  if (incomplete !== null) {
    return {
      kind: 'refused',
      reason: 'files-missing',
      detail: `the copy of ${join(source, incomplete.name)} came out incomplete, and ${formatStoreState(request.dataPath, files.hasLive)}. Check that nothing else changes the backup, then run the restore again`,
    };
  }

  return null;
}

// Throws when the disk or the folder's permissions won't say, because such a file isn't lost.
function probeIsWhole(folder: string, file: KeptFile): boolean {
  const entry = lstatSync(join(folder, file.name), { throwIfNoEntry: false });

  return entry?.isFile() === true && entry.size === file.sealedBytes;
}

async function readAttachmentConflict(
  copy: NonNullable<BackupFiles['filesCopy']>,
  kept: readonly KeptFile[],
): Promise<RefusedRestore | null> {
  for (const file of kept) {
    const path = join(copy.to, file.name);
    const entry = lstatSync(path, { throwIfNoEntry: false });

    if (entry === undefined) {
      continue;
    }

    if (
      !entry.isFile() ||
      entry.size !== file.sealedBytes ||
      !(await readMatchingBytes(path, join(copy.from, file.name), file.sealedBytes))
    ) {
      return {
        kind: 'refused',
        reason: 'files-missing',
        detail: `${path} does not match the required file in the backup. Keep both copies and verify the backup before retrying`,
      };
    }
  }

  return null;
}

const COMPARE_CHUNK_BYTES = 1024 * 1024;

async function readMatchingBytes(
  path: string,
  backupPath: string,
  sizeBytes: number,
): Promise<boolean> {
  const destination = Bun.file(path);
  const backup = Bun.file(backupPath);

  for (let start = 0; start < sizeBytes; start += COMPARE_CHUNK_BYTES) {
    const end = Math.min(start + COMPARE_CHUNK_BYTES, sizeBytes);

    const [kept, saved] = await Promise.all([
      destination.slice(start, end).arrayBuffer(),
      backup.slice(start, end).arrayBuffer(),
    ]);

    if (saved.byteLength !== end - start || !Bun.deepEquals(kept, saved)) {
      return false;
    }
  }

  return true;
}
