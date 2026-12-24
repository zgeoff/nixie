import { z } from 'zod';
import type { RepositorySettings } from '../settings/read-job-settings.ts';
import { RepositoryError } from '../types.ts';
import type { Repository, Snapshot, SnapshotMark } from '../types.ts';
import { UNFINISHED_TAG } from './constants.ts';
import { formatPublishTag } from './format-publish-tag.ts';
import { formatTags } from './format-tags.ts';
import { parseTags } from './parse-tags.ts';
import type { ResticEnd, StartRestic } from './types.ts';

export interface ResticRepositoryOptions {
  // What a failure calls the repository, such as data.
  readonly label: string;
  readonly settings: RepositorySettings;
  readonly resticPath: string;
  readonly storageEnv: Readonly<Record<string, string>>;
  readonly startRestic: StartRestic;

  // Whether it can write. A credential that only reads can't write restic's lock file, so a reader
  // takes no lock.
  readonly access: 'writes' | 'reads';
}

// The exit codes that restic keeps for one cause each.
const UNREAD_SOURCE_EXIT = 3;
const NO_REPOSITORY_EXIT = 10;
const LOCKED_EXIT = 11;

// One host for every snapshot, because a container's own name changes.
const HOST = 'nixie';

const listedSnapshot = z.object({
  id: z.string(),
  time: z.iso.datetime({ offset: true }),
  paths: z.array(z.string()),
  tags: z.array(z.string()).default([]),
});

const snapshotsSchema = z.array(listedSnapshot);
const indexedPack = z.object({ id: z.string() });
const packIndexSchema = z.object({ packs: z.array(indexedPack) });
const nodeSchema = z.object({ name: z.string(), type: z.string() });

export function openResticRepository(options: ResticRepositoryOptions): Repository {
  const label = options.label;
  const readFlags = options.access === 'reads' ? ['--no-lock'] : [];

  // The password goes by the environment alone, so no list of processes shows it. The cache stays
  // off, so this machine keeps no copy of the repository's index.
  const startOnce = (args: readonly string[], stdinPath: string | null) =>
    options.startRestic({
      command: [options.resticPath, '--no-cache', ...args],
      env: {
        ...options.storageEnv,
        RESTIC_REPOSITORY: options.settings.address,
        RESTIC_PASSWORD: options.settings.password,

        // restic reads the time of a copy in the zone of its environment.
        TZ: 'UTC',
      },
      stdinPath,
    });

  const start = async (
    args: readonly string[],
    stdinPath: string | null = null,
  ): Promise<ResticEnd> => {
    const ended = await startOnce(args, stdinPath);

    if (ended.exitCode !== LOCKED_EXIT) {
      return ended;
    }

    // A killed job leaves its lock behind. restic removes only one whose process is gone, or that is
    // 30 minutes old.
    await startOnce(['unlock'], null);

    return startOnce(args, stdinPath);
  };

  const requireDone = (step: string, ended: ResticEnd): string => {
    if (ended.exitCode === 0) {
      return ended.stdout;
    }

    throw new RepositoryError(
      `restic ${step} in the ${label} repository exited ${String(ended.exitCode)}: ${formatStderr(ended.stderr, options)}`,
    );
  };

  const removeSnapshots = async (snapshotIDs: readonly string[]): Promise<void> => {
    if (snapshotIDs.length > 0) {
      const ended = await start(['forget', ...snapshotIDs, '--prune', '--max-unused', '0']);

      requireDone('forget', ended);
    }
  };

  const write = async (
    args: readonly string[],
    mark: SnapshotMark,
    stdinPath: string | null,
  ): Promise<string> => {
    const tags = formatTags(mark).flatMap((tag) => ['--tag', tag]);

    // The time of the copy, because the set may have waited for storage.
    const time = ['--time', formatResticTime(mark.takenAtMs)];

    const ended = await start(
      [
        'backup',
        '--json',
        '--quiet',
        '--host',
        HOST,
        '--group-by',
        'host',
        ...time,
        ...tags,
        ...args,
      ],
      stdinPath,
    );

    const snapshotID = findSnapshotID(ended.stdout);

    // restic keeps a snapshot of what it could read, which would pass for a whole one.
    if (ended.exitCode === UNREAD_SOURCE_EXIT && snapshotID !== null) {
      await removeSnapshots([snapshotID]);
    }

    requireDone('backup', ended);

    if (snapshotID === null) {
      throw new RepositoryError(`restic backup in the ${label} repository named no snapshot`);
    }

    return snapshotID;
  };

  const parseSnapshots = (ended: ResticEnd): readonly Snapshot[] => {
    const listed = parseLine(requireDone('snapshots', ended), snapshotsSchema);

    if (listed === null) {
      throw new RepositoryError(`restic listed the ${label} repository in an unknown shape`);
    }

    return listed.map((snapshot) => {
      const tagged = parseTags(snapshot.tags);
      const mark = tagged === null ? null : { ...tagged, takenAtMs: Date.parse(snapshot.time) };

      return {
        snapshotID: snapshot.id,
        mark,
        isUnfinished: mark !== null && snapshot.tags.includes(UNFINISHED_TAG),
        paths: snapshot.paths,
      };
    });
  };

  const readIDs = async (type: 'packs' | 'index'): Promise<readonly string[]> => {
    const ended = await start(['list', type]);

    return requireDone(`list ${type}`, ended)
      .split('\n')
      .filter((line) => line !== '');
  };

  const readIndexedPackIDs = async (indexID: string): Promise<readonly string[]> => {
    const ended = await start(['cat', 'index', indexID]);

    const index = parseLine(requireDone('cat index', ended), packIndexSchema);

    if (index === null) {
      throw new RepositoryError(
        `restic gave an index of the ${label} repository in an unknown shape`,
      );
    }

    return index.packs.map((pack) => pack.id);
  };

  const startList = () => start([...readFlags, 'snapshots', '--json']);

  return {
    readSnapshots: async () => {
      const listed = await startList();

      return listed.exitCode === NO_REPOSITORY_EXIT ? null : parseSnapshots(listed);
    },
    create: async () => {
      const made = await start(['init']);

      requireDone('init', made);
    },
    listSnapshots: async () => {
      const listed = await startList();

      return parseSnapshots(listed);
    },
    writeFile: (path, name, mark) => write(['--stdin', '--stdin-filename', name], mark, path),
    writePaths: (paths, mark) =>
      write(['--tag', UNFINISHED_TAG, '--exclude', '*.partial', '--', ...paths], mark, null),
    finishSnapshot: async (snapshotID) => {
      const ended = await start(['tag', '--remove', UNFINISHED_TAG, snapshotID]);

      requireDone('tag', ended);
    },
    removeSnapshots,
    prune: async () => {
      const ended = await start(['prune', '--max-unused', '0']);

      requireDone('prune', ended);
    },

    // restic takes a pack out of its index before it deletes it, and reports success when storage
    // refuses the delete.
    readHasLeftovers: async () => {
      // One after the other, because restic can stall for 5 seconds on two locks at once.
      const stored = await readIDs('packs');
      const indexIDs = await readIDs('index');

      const unknown = new Set(stored);

      // One at a time, because each takes a process, and a repository can hold many.
      for (const indexID of indexIDs) {
        const indexed = await readIndexedPackIDs(indexID);

        for (const packID of indexed) {
          unknown.delete(packID);
        }
      }

      return unknown.size > 0;
    },
    removeOldSnapshots: async (retention, newest) => {
      const ended = await start([
        'forget',
        '--group-by',
        '',
        '--keep-hourly',
        String(retention.hourly),
        '--keep-daily',
        String(retention.daily),
        '--keep-weekly',
        String(retention.weekly),
        '--keep-monthly',
        String(retention.monthly),
        '--keep-tag',
        formatPublishTag(newest.publish),
        '--prune',
      ]);

      requireDone('forget', ended);
    },
    check: async () => {
      const ended = await start(['check', '--read-data']);

      requireDone('check', ended);
    },
    restore: async (snapshotID, folder, to) => {
      const ended = await start([
        ...readFlags,
        'restore',
        `${snapshotID}:${folder}`,
        '--target',
        to,
      ]);

      requireDone('restore', ended);
    },
    listFileNames: async (snapshotID, folder) => {
      const ended = await start([...readFlags, 'ls', '--json', snapshotID, folder]);

      return requireDone('ls', ended)
        .split('\n')
        .flatMap((line) => {
          const node = parseLine(line, nodeSchema);

          return node?.type === 'file' ? [node.name] : [];
        });
    },
  };
}

const MAX_FAILURE_CHARACTERS = 500;
const SECRET_NAME = /KEY|SECRET|TOKEN|PASS|CREDENTIAL|SAS/iu;

// The address and every secret go from the text, because nixie keeps it in its log.
function formatStderr(
  stderr: string,
  options: Pick<ResticRepositoryOptions, 'label' | 'settings' | 'storageEnv'>,
): string {
  const settings = options.settings;

  const secrets = Object.entries(options.storageEnv).filter(
    ([name, value]) => SECRET_NAME.test(name) && value !== '',
  );

  // Longest first, because one that is a part of another would leave the rest of it in the text.
  const hidden = [
    { text: settings.address, label: `<${options.label} repository>` },
    { text: settings.password, label: '<password>' },
    ...secrets.map(([, value]) => ({ text: value, label: '<credential>' })),
  ].toSorted((left, right) => right.text.length - left.text.length);

  return hidden
    .reduce((text, entry) => text.replaceAll(entry.text, entry.label), stderr)
    .replaceAll(/\/\/[^/\s@]+@/gu, '//<credential>@')
    .trim()
    .slice(0, MAX_FAILURE_CHARACTERS);
}

// The one form of a time that restic takes, such as 2031-02-03 09:00:00.
function formatResticTime(atMs: number): string {
  return new Date(atMs).toISOString().slice(0, 19).replace('T', ' ');
}

const summarySchema = z.object({ message_type: z.literal('summary'), snapshot_id: z.string() });

function findSnapshotID(stdout: string): string | null {
  return (
    stdout
      .split('\n')
      .map((line) => parseLine(line, summarySchema))
      .find((summary) => summary !== null)?.snapshot_id ?? null
  );
}

function parseLine<T>(line: string, schema: z.ZodType<T>): T | null {
  try {
    return schema.safeParse(JSON.parse(line)).data ?? null;
  } catch {
    return null;
  }
}
