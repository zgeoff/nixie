import { mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { RepositoryError } from '../types.ts';
import type { Repository, Snapshot, SnapshotMark } from '../types.ts';

export type RepositoryCall = keyof Repository;

export interface TestRepository extends Repository {
  // The marks of what it holds, oldest first.
  readonly readMarks: () => readonly (SnapshotMark | null)[];
  readonly readIDs: () => readonly string[];

  // Adds a snapshot that another job wrote, one second after the epoch when it gives no time.
  readonly add: (
    snapshot: Omit<Snapshot, 'shippedAtMs'> & Partial<Pick<Snapshot, 'shippedAtMs'>>,
  ) => void;

  // Runs the hook as each call starts. A hook that throws fails the call.
  readonly setHook: (hook: (call: RepositoryCall) => Promise<void> | void) => void;

  // Runs the hook once, as the nth of these calls from now on starts. Returns whether it ran.
  readonly setHookAt: (call: RepositoryCall, nth: number, hook: () => void) => () => boolean;

  // Whether storage refuses to delete bytes, as it does with no error.
  readonly setRefusesDeletes: (refuses: boolean) => void;
}

interface Held extends Snapshot {
  // Each file by its path in the snapshot.
  readonly files: ReadonlyMap<string, Uint8Array>;
}

// A repository in memory. Null snapshots stand for a storage where none was made yet.
export function createTestRepository(name: string): TestRepository {
  const held: { snapshots: readonly Held[] | null; count: number } = { snapshots: null, count: 0 };
  const storage = { refusesDeletes: false, hasLeftovers: false };
  const hooks: { hook: (call: RepositoryCall) => Promise<void> | void } = { hook: () => {} };

  const requireSnapshots = (): readonly Held[] => {
    if (held.snapshots === null) {
      throw new RepositoryError(`there is no ${name} repository`);
    }

    return held.snapshots;
  };

  const append = (snapshot: Omit<Held, 'snapshotID' | 'shippedAtMs'>): string => {
    held.count += 1;

    const snapshotID = `${name}-${String(held.count)}`;

    held.snapshots = [...requireSnapshots(), { ...snapshot, snapshotID, shippedAtMs: 1000 }];

    return snapshotID;
  };

  const getSnapshot = (snapshotID: string): Held => {
    const found = requireSnapshots().find((snapshot) => snapshot.snapshotID === snapshotID);

    if (found === undefined) {
      throw new RepositoryError(`the ${name} repository holds no ${snapshotID}`);
    }

    return found;
  };

  const list = () =>
    requireSnapshots().map((snapshot): Snapshot => ({
      snapshotID: snapshot.snapshotID,
      shippedAtMs: snapshot.shippedAtMs,
      mark: snapshot.mark,
      isUnfinished: snapshot.isUnfinished,
      paths: snapshot.paths,
    }));

  return {
    setRefusesDeletes: (refuses) => {
      storage.refusesDeletes = refuses;
    },
    readMarks: () => (held.snapshots ?? []).map((snapshot) => snapshot.mark),
    readIDs: () => (held.snapshots ?? []).map((snapshot) => snapshot.snapshotID),
    add: (snapshot) => {
      held.snapshots = [
        ...(held.snapshots ?? []),
        { shippedAtMs: 1000, ...snapshot, files: new Map() },
      ];
    },
    setHook: (hook) => {
      hooks.hook = hook;
    },
    setHookAt: (call, nth, hook) => {
      const seen = { calls: 0 };

      hooks.hook = (made) => {
        seen.calls += made === call ? 1 : 0;

        if (made === call && seen.calls === nth) {
          hook();
        }
      };

      return () => seen.calls >= nth;
    },
    readSnapshots: async () => {
      await hooks.hook('readSnapshots');

      return held.snapshots === null ? null : list();
    },
    create: async () => {
      await hooks.hook('create');

      held.snapshots ??= [];
    },
    listSnapshots: async () => {
      await hooks.hook('listSnapshots');

      return list();
    },
    writeFile: async (path, fileName, mark) => {
      await hooks.hook('writeFile');

      const bytes = await readFile(path);

      return append({
        mark,
        isUnfinished: false,
        paths: [`/${fileName}`],
        files: new Map([[`/${fileName}`, bytes]]),
      });
    },
    writePaths: async (paths, mark) => {
      await hooks.hook('writePaths');

      const files = await Promise.all(paths.map((path) => readFiles(path)));

      return append({ mark, isUnfinished: true, paths, files: new Map(files.flat()) });
    },
    finishSnapshot: async (snapshotID) => {
      await hooks.hook('finishSnapshot');

      const finished = {
        ...getSnapshot(snapshotID),
        isUnfinished: false,
        snapshotID: `${snapshotID}-finished`,
      };

      held.snapshots = requireSnapshots().map((snapshot) =>
        snapshot.snapshotID === snapshotID ? finished : snapshot,
      );
    },
    removeSnapshots: async (snapshotIDs) => {
      if (snapshotIDs.length === 0) {
        return;
      }

      await hooks.hook('removeSnapshots');

      held.snapshots = requireSnapshots().filter(
        (snapshot) => !snapshotIDs.includes(snapshot.snapshotID),
      );

      storage.hasLeftovers = storage.refusesDeletes;
    },
    prune: async () => {
      await hooks.hook('prune');

      storage.hasLeftovers &&= storage.refusesDeletes;
    },
    readHasLeftovers: async () => {
      await hooks.hook('readHasLeftovers');

      return storage.hasLeftovers;
    },
    removeOldSnapshots: async () => {
      await hooks.hook('removeOldSnapshots');
    },
    check: async () => {
      await hooks.hook('check');
    },
    restore: async (snapshotID, folder, to, file) => {
      await hooks.hook('restore');

      const files = [...getSnapshot(snapshotID).files].filter(
        ([path]) => dirname(path) === folder && (file === undefined || basename(path) === file),
      );

      await mkdir(to, { recursive: true });

      await Promise.all(files.map(([path, bytes]) => Bun.write(join(to, basename(path)), bytes)));
    },
    listFileNames: async (snapshotID, folder) => {
      await hooks.hook('listFileNames');

      return [...getSnapshot(snapshotID).files.keys()]
        .filter((path) => dirname(path) === folder)
        .map((path) => basename(path));
    },
  };
}

async function readFiles(path: string): Promise<readonly (readonly [string, Uint8Array])[]> {
  const info = await stat(path);

  const names = info.isDirectory() ? await readdir(path) : [];
  const paths = info.isDirectory() ? names.map((name) => join(path, name)) : [path];

  return Promise.all(paths.map(async (file) => [file, await readFile(file)] as const));
}
