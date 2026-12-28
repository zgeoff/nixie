import type { ChallengeSolver } from '@heynixie/computer';
import { createFolderStorage, listKeptInFolder } from '@heynixie/files';
import { createLiveFeeds } from '@heynixie/http-surface';
import type { LiveFeeds } from '@heynixie/http-surface';
import type { Log, LogFields } from '@heynixie/kernel';
import { readSocketPath, serveStarting } from '@heynixie/local-server';
import type { Listening } from '@heynixie/local-server';
import { toErrorFields } from '@heynixie/logger';
import { createCapsolver } from '@heynixie/solver-capsolver';
import {
  checkDataFile,
  createBackupSource,
  createDiskCheck,
  createFilesCheck,
  createFilesFolder,
  createStoreCheck,
  openInstalledStore,
  openNodeFolder,
  readFoldersIssue,
  readOutage,
  readWayBack,
  startHeartbeat,
  writeBackup,
} from '@heynixie/store-sqlite';
import type { SqliteStore } from '@heynixie/store-sqlite';
import { systemClock, toSettledResult } from '@zgeoff/std';
import { openHostCommands } from '../host/open-host-commands.ts';
import type { CommandIO } from '../run-nixie-command.ts';
import { readDrawingPage } from '../screens/read-drawing-page.ts';
import { serveWeb } from '../serve/serve-web.ts';
import { DISK_FULL_PERCENT, NIXIE_STOP_GRACE_MS } from './constants.ts';
import { openCopiedHost } from './open-copied-host.ts';
import type { NixieHost } from './open-nixie-host.ts';
import { openNixieModel } from './open-nixie-model.ts';
import { pickNixieEncoder } from './pick-nixie-encoder.ts';
import type { NixieSettings } from './pick-nixie-settings.ts';
import { readMountedSecret } from './read-mounted-secret.ts';
import { readReaderTokens } from './read-reader-tokens.ts';
import type { NixieStartDeps } from './start-nixie-host.ts';
import type { MountedFiles } from './types.ts';

export interface StartSettings extends NixieSettings {
  readonly webDir: string | null;

  // The folder nixie shares with the backup job, even while scheduled backups are off.
  readonly backupDir: string | null;
}

type StopReport = Awaited<ReturnType<NixieHost['stop']>>;

// Serves health, then opens the store and the host, and runs until the operator asks it to stop.
// Returns the exit code. A start that refuses or throws closes what it opened, last first.
export async function runNixieStart(
  io: CommandIO,
  settings: StartSettings,
  deps: NixieStartDeps,
): Promise<number> {
  // Before the socket, which opens beside the data file and would refuse a missing folder first.
  const issue =
    checkDataFile(settings.dataPath) ??
    readFoldersIssue({
      filesDir: settings.filesDir,
      backupDir: settings.backup?.folder ?? null,
      dataPath: settings.dataPath,
      rootKeyPath: settings.rootKeyPath,
      requestCopiesDir: settings.requestCopies?.folder ?? null,
      sources: [],
    });

  if (issue !== null) {
    logRefusal(deps.log, issue);

    return 1;
  }

  const served = await serveStarting({
    listen: settings.serve,
    webDir: settings.webDir,
    socketPath: readSocketPath(settings.dataPath),
    clock: deps.clock,
    log: deps.log,
  });

  if (served.kind === 'refused') {
    logRefusal(deps.log, served);

    return 1;
  }

  const listening = served.listening;
  let report: StopReport | null;

  try {
    report = await runServed(io, settings, deps, listening);
  } finally {
    await listening.stop();
  }

  if (report === null) {
    return 1;
  }

  for (const work of report.abandoned) {
    deps.log('nixie.stop_abandoned', { work }, 'error');
  }

  deps.log('nixie.stopped');

  return report.errors.length === 0 && report.abandoned.length === 0 ? 0 : 1;
}

interface Refusal {
  readonly reason: string;
  readonly detail: string;
}

function logRefusal(log: Log, refusal: Refusal, fields: LogFields = {}): void {
  log(
    'nixie.start_refused',
    { reason: refusal.reason, detail: refusal.detail, ...fields },
    'error',
  );
}

// Runs the host behind the open server, and returns how its stop went, or null for a start that
// refused.
async function runServed(
  io: CommandIO,
  settings: StartSettings,
  deps: NixieStartDeps,
  listening: Listening,
): Promise<StopReport | null> {
  const live = createLiveFeeds({
    clock: deps.clock,
    ids: deps.ids,
    log: deps.log,
  });

  const origin = pickOrigin(settings.serve, listening.port);
  const served = origin === null ? deps : { ...deps, origin };

  const opened = await openHost(io, settings, served, live);

  if (opened === null) {
    return null;
  }

  try {
    return await runUntilStopped(io, settings, { ...opened, deps, listening, origin, live });
  } catch (error) {
    await toSettledResult(opened.nixie.stop({ graceMs: 0 }));

    throw error;
  }
}

// The address that browsers open: the one in the settings, or this machine's own, which every browser
// on it takes a passkey from. Null for a start that serves none.
function pickOrigin(serve: StartSettings['serve'], port: number | null): string | null {
  return port === null ? null : (serve?.origin ?? `http://localhost:${String(port)}`);
}

interface OpenHost {
  readonly store: SqliteStore;
  readonly nixie: NixieHost;
}

const DEFAULT_OUTAGE_NOTICE_MINUTES = 10;

// Opens the store and the host on it, or logs why not and returns null, with the store closed.
async function openHost(
  io: CommandIO,
  settings: StartSettings,
  startDeps: NixieStartDeps,
  live: LiveFeeds,
): Promise<OpenHost | null> {
  const mountedSecrets = new Set<string>();

  const mounted: MountedFiles = { readText: io.readText, secrets: mountedSecrets };

  const deps = {
    ...startDeps,
    mountedSecrets,
    readDrawingPage: () => readDrawingPage(io.readText, settings.webDir),
  };

  const readers = await readReaderTokens(settings.readerTokensPath, mounted);

  if (readers.kind === 'refused') {
    logRefusal(deps.log, readers);

    return null;
  }

  const outage = await readOutage(
    settings.dataPath,
    deps.clock.now(),
    (settings.outageNoticeMinutes ?? DEFAULT_OUTAGE_NOTICE_MINUTES) * 60_000,
  );

  // Hold the store before the model opens, so a refused store never reaches the sandbox runtime.
  const opened = await openInstalledStore(settings, deps);

  if (opened.kind === 'refused') {
    logRefusal(deps.log, opened);

    return null;
  }

  const filesIssue = await createFirstFilesFolder(opened.store, settings);

  if (filesIssue !== null) {
    await opened.store.close();

    logRefusal(deps.log, filesIssue);

    return null;
  }

  // The model can take long to open, and nothing reads the store meanwhile.
  const started = await Promise.race([
    openModel(io, settings, mounted),
    opened.store.ended.then(() => null),
  ]);

  if (started === null) {
    await toSettledResult(opened.store.close());

    throw new Error("the store's thread ended");
  }

  if (started.kind === 'failed') {
    await opened.store.close();

    logRefusal(
      deps.log,
      {
        reason: 'model',
        detail:
          'check the NIXIE_MODEL, NIXIE_CODE_IMAGE, NIXIE_COMPUTER_IMAGE and NIXIE_IMPD settings and their files, or unset them all to start nixie without a model',
      },
      { ...toErrorFields(started.error), ...pickErrorPath(started.error) },
    );

    return null;
  }

  const encoder = pickNixieEncoder(settings.encoderDir);

  const keptFolder = {
    filesDir: settings.filesDir,
    listKept: () => listKeptInFolder(opened.store),
  };

  // Closes the store itself when it refuses or throws.
  const hosted = await openCopiedHost(opened, settings, {
    ...deps,
    networkSettings: settings.network,
    toolServerOrigins: io.toolServerOrigins ?? [],
    textsSettings: settings.texts,
    ...(io.openNetwork === undefined ? {} : { openNetwork: io.openNetwork }),
    readerTokenDigests: readers.digests,
    ...(outage === null ? {} : { outage }),
    live,
    readLastShownAtMs: live.readLastShownAtMs,
    checks: [
      createStoreCheck(opened.store),
      createDiskCheck(
        {
          paths: [
            settings.dataPath,
            settings.filesDir,
            settings.backup?.folder,
            settings.requestCopies?.folder,
          ].filter((path) => path !== null && path !== undefined),
          fullPercent: DISK_FULL_PERCENT,
        },
        io.readVolume,
      ),
      createFilesCheck(keptFolder),
    ],
    ...started.model,
    computerSettings: {
      locale: settings.computerLocale ?? null,
      solver: buildSolver(settings.solverKeyPath, mounted),
      handBackAfterMs: settings.handBackAfterMs ?? null,
      handOverLapsesAfterMs: settings.handOverLapsesAfterMs ?? null,
    },
    vaultSettings: {
      pendingNoticeAfterMs: settings.vaultPendingNoticeAfterMs ?? null,
      failedPagesKept: settings.vaultDumpsKept ?? null,
    },
    ...(settings.backup === null
      ? {}
      : {
          backups: createBackupSource(
            opened.store,
            opened.keyRing,
            {
              dataPath: settings.dataPath,
              backup: settings.backup,
              keptFolder,
              rootKeyPath: settings.rootKeyPath,
              listKeptFiles: listKeptInFolder,
            },
            deps,
          ),
        }),
    ...(encoder === null ? {} : { encoder }),
    ...(settings.filesDir === null
      ? {}
      : { fileStorage: createFolderStorage(openNodeFolder(settings.filesDir)) }),
    ...(settings.requestCopies === undefined
      ? {}
      : {
          requestCopies: {
            storage: createFolderStorage(openNodeFolder(settings.requestCopies.folder)),
            startsOn: settings.requestCopies.startsOn,
            days: settings.requestCopies.days,
            bytes: settings.requestCopies.bytes,
          },
        }),
  });

  if (hosted.kind === 'refused') {
    const wayBack = await readWayBack({ dataPath: settings.dataPath, reason: hosted.reason });

    const next: LogFields = wayBack === null ? {} : { wayBack };

    logRefusal(deps.log, hosted, next);

    return null;
  }

  return { store: opened.store, nixie: hosted.nixie };
}

// Makes the files folder that the backup job looks for, or says why it can't. A folder that is gone
// while nixie keeps files in it stays gone, so the job refuses it, since an empty one would pass for
// all of them.
async function createFirstFilesFolder(
  store: SqliteStore,
  settings: StartSettings,
): Promise<Refusal | null> {
  if (settings.backup === null || settings.filesDir === null) {
    return null;
  }

  const kept = await listKeptInFolder(store);

  return kept.length > 0 ? null : createFilesFolder(settings.filesDir);
}

type Opened<T> =
  | ({ readonly kind: 'open' } & T)
  | { readonly kind: 'failed'; readonly error: unknown };

// Opens the model from its settings, or none when no model is set. Its failure is the operator's to
// fix in the settings or their files, so it comes back as a value.
async function openModel(
  io: CommandIO,
  settings: NixieSettings,
  mounted: MountedFiles,
): Promise<Opened<{ model: Awaited<ReturnType<typeof openNixieModel>> }>> {
  if (settings.model === null) {
    return { kind: 'open', model: {} };
  }

  try {
    const model = await openNixieModel(settings.model, {
      openRuntime: io.openRuntime,
      readGuestScript: io.readGuestScript,
      mounted,
    });

    return { kind: 'open', model };
  } catch (error) {
    return { kind: 'failed', error };
  }
}

// The file that a file system error names, which the operator set. Any other error names none.
function pickErrorPath(error: unknown): LogFields {
  return error instanceof Error && 'path' in error && typeof error.path === 'string'
    ? { path: error.path }
    : {};
}

// Reads its key from the mounted file at each challenge.
function buildSolver(keyPath: string | undefined, mounted: MountedFiles): ChallengeSolver | null {
  return keyPath === undefined
    ? null
    : createCapsolver({
        readKey: () => readMountedSecret(keyPath, mounted),
        clock: systemClock,
      });
}

interface RunningParts extends OpenHost {
  readonly deps: NixieStartDeps;
  readonly listening: Listening;
  readonly origin: string | null;
  readonly live: LiveFeeds;
}

// Serves the host until the operator asks it to stop, then stops it: first what comes in, then the
// work. It stops at once when the store's thread ends, because nothing works from then on, and the
// report says so.
async function runUntilStopped(
  io: CommandIO,
  settings: StartSettings,
  running: RunningParts,
): Promise<StopReport> {
  const nixie = running.nixie;
  const listening = running.listening;
  const deps = running.deps;

  // A backup copies the store this start holds, which reads and writes meanwhile.
  const backup = async (folder: string) => {
    const written = await writeBackup(running.store, {
      folder,
      dataPath: settings.dataPath,
      filesDir: settings.filesDir,
      backupDir: settings.backupDir,
      rootKeyPath: settings.rootKeyPath,
      listKeptFiles: listKeptInFolder,
      clock: deps.clock,
      ids: deps.ids,
    });

    if (written.kind === 'written') {
      nixie.log('nixie.backed_up', { copyID: written.copyID, copyMs: written.copyMs });
    }

    return written;
  };

  listening.attach({
    web: serveWeb(nixie, { clock: deps.clock, log: nixie.log, live: running.live }),
    health: nixie.health.status,
    commands: openHostCommands(nixie, backup),
  });

  const stopHeartbeat = startHeartbeat({
    dataPath: settings.dataPath,
    clock: deps.clock,
    onError: (error) => {
      nixie.log('nixie.heartbeat_failed', { ...toErrorFields(error) }, 'warn');
    },
  });

  let hasStoreEnded: boolean;

  // Also when the wait throws, so the heartbeat never outlives the store.
  try {
    nixie.log('nixie.running', { dataPath: settings.dataPath });

    if (running.origin !== null) {
      nixie.log('nixie.serving', { url: running.origin });
    }

    hasStoreEnded = await Promise.race([
      io.stopRequested.then(() => false),
      running.store.ended.then(() => true),
    ]);
  } finally {
    // First what can't fail, so a heartbeat that ends badly leaves no request open.
    listening.endRequests();

    await stopHeartbeat();
  }

  if (!hasStoreEnded) {
    return nixie.stop({ graceMs: NIXIE_STOP_GRACE_MS });
  }

  const report = await nixie.stop({ graceMs: 0 });

  return { ...report, errors: [...report.errors, "the store's thread ended"] };
}
