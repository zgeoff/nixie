import { renameSync } from 'node:fs';
import { createFolderStorage } from '@heynixie/files';
import { createLiveFeeds } from '@heynixie/http-surface';
import { SANDBOX_HOST_WORKER } from '@heynixie/sandboxes';
import {
  COPY_FILES,
  checkDataFile,
  openInstalledStore,
  openSqliteStore,
  openWriterLock,
  restoreStoreCopy,
  writeStoreCopy,
} from '@heynixie/store-sqlite';
import { isOneOf, systemClock } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { parseCopyArgs } from './backup/parse-copy-args.ts';
import type { CopyArgs } from './backup/parse-copy-args.ts';
import { readWayBack } from './backup/read-way-back.ts';
import { runBackup } from './backup/run-backup.ts';
import { runRestore } from './backup/run-restore.ts';
import { writeBackup } from './backup/write-backup.ts';
import { writeMissingFiles } from './backup/write-missing-files.ts';
import { readNixieSettings } from './config/read-nixie-settings.ts';
import { parseExportArgs } from './export/parse-export-args.ts';
import { runExport } from './export/run-export.ts';
import { openNodeFolder } from './files/open-node-folder.ts';
import { HOST_BACKUP_TIMEOUT_MS, HOST_EXPORT_TIMEOUT_MS } from './host/constants.ts';
import type { BackupAnswer } from './host/host-contract.ts';
import { requestOperatorCode } from './host/request-operator-code.ts';
import { serveHostSocket } from './host/serve-host-socket.ts';
import type { HostSocket } from './host/serve-host-socket.ts';
import { makePreviewWriter } from './loop/make-preview-writer.ts';
import { readOutage } from './outage/read-outage.ts';
import { startHeartbeat } from './outage/start-heartbeat.ts';
import { openStartingServer } from './serve/open-starting-server.ts';
import type { NixieWorkerFailure } from './start/build-nixie.ts';
import { checkNixieEncoder } from './start/check-nixie-encoder.ts';
import { NIXIE_STOP_GRACE_MS } from './start/constants.ts';
import { installNixieHost } from './start/install-nixie-host.ts';
import { openCopiedHost } from './start/open-copied-host.ts';
import type { NixieHost } from './start/open-nixie-host.ts';
import { openNixieModel } from './start/open-nixie-model.ts';
import type { NixieModelPorts } from './start/open-nixie-model.ts';
import { pickNixieEncoder } from './start/pick-nixie-encoder.ts';
import { pickNixieSettings } from './start/pick-nixie-settings.ts';
import type { NixieSettings } from './start/pick-nixie-settings.ts';
import type { NixieStartDeps } from './start/start-nixie-host.ts';
import { systemIDs } from './start/system-ids.ts';
import type { NixieEnv } from './types.ts';

export interface CommandIO extends Pick<NixieModelPorts, 'openRuntime' | 'readGuestScript'> {
  readonly argv: readonly string[];
  readonly env: NixieEnv;

  // the platform's fetch, which each command that asks a running nixie sends through
  readonly fetch: typeof fetch;
  readonly print: (line: string) => void;

  // Resolves when the operator asks the running host to stop, such as on SIGTERM.
  readonly stopRequested: Promise<void>;

  // The clock the host and the served API read. Left out, the system clock.
  readonly clock?: Clock;
}

const usage =
  'usage: nixie install | nixie start | nixie enrol-code | nixie backup --to <folder> | nixie restore --from <folder> --yes | nixie export --to <file>, with NIXIE_DATA_PATH and NIXIE_ROOT_KEY_PATH set; to serve the API and web client on loopback, set NIXIE_PORT (in a container, reach it on the host network) and NIXIE_WEB_DIR as needed, then sign a browser in with a code from nixie enrol-code; NIXIE_OWNER_ZONE (default UTC) sets the zone your rules read the time in; NIXIE_OWNER_NAME is the name the model calls you, and NIXIE_WAKE_AFTER, a duration such as 15m, wakes the idle conversation; NIXIE_ENCODER_DIR names the folder of the search model, which nixie check-encoder checks; without it, start searches by keywords alone';

const COMMANDS = [
  'install',
  'start',
  'enrol-code',
  'check-encoder',
  'backup',
  'restore',
  'export',
] as const;

// These go on past a refused setting, because you may need them to get back in.
const LENIENT_COMMANDS = ['enrol-code', 'check-encoder'] as const;

// Returns the process exit code: 0 done, 1 refused, failed or stopped with an error, 2 a usage
// mistake.
export async function runNixieCommand(io: CommandIO): Promise<number> {
  const [command, ...args] = io.argv;
  const takesFlags = command === 'backup' || command === 'restore' || command === 'export';

  if (command === undefined || !isOneOf(command, COMMANDS) || (args.length > 0 && !takesFlags)) {
    io.print(usage);

    return 2;
  }

  const read = readNixieSettings(io.env);

  if (read.kind === 'refused') {
    for (const line of read.lines) {
      io.print(line);
    }

    if (!isOneOf(command, LENIENT_COMMANDS)) {
      return 1;
    }
  }

  const settings = read.settings;

  if (command === 'backup' || command === 'restore') {
    const parsed = parseCopyArgs(command, args);
    const dataPath = settings.NIXIE_DATA_PATH;

    if (parsed.kind === 'usage' || dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    return runCopyCommand(io, parsed, {
      dataPath,
      filesDir: settings.NIXIE_FILES_DIR ?? null,
      rootKeyPath: settings.NIXIE_ROOT_KEY_PATH ?? null,
    });
  }

  if (command === 'export') {
    const parsed = parseExportArgs(args);
    const dataPath = settings.NIXIE_DATA_PATH;

    if (parsed.kind === 'usage' || dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    return runExport({
      to: parsed.to,
      socketPath: readSocketPath(dataPath),
      send: io.fetch,
      print: io.print,
      hostDeadlineMs: HOST_EXPORT_TIMEOUT_MS,
    });
  }

  if (command === 'check-encoder') {
    const encoderDir = settings.NIXIE_ENCODER_DIR;

    if (encoderDir === undefined) {
      io.print(usage);

      return 2;
    }

    return checkNixieEncoder(encoderDir, io.print);
  }

  if (command === 'enrol-code') {
    const dataPath = settings.NIXIE_DATA_PATH;

    if (dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    return printOperatorCode(io, readSocketPath(dataPath));
  }

  const picked = pickNixieSettings(settings, command);

  if (picked.kind === 'usage') {
    const line = picked.issue === null ? usage : `${usage}; ${picked.issue}`;

    io.print(line);

    return 2;
  }

  if (picked.kind === 'refused') {
    io.print(`refused ${picked.reason}: ${picked.detail}`);

    return 1;
  }

  const clock = io.clock ?? systemClock;

  const deps: NixieStartDeps = {
    clock,
    ids: systemIDs,
    onCommitHookError: (error) => {
      io.print(`warning: a commit hook failed: ${String(error)}`);
    },
  };

  const exitCode = await (command === 'install'
    ? runInstall(io, picked.settings, deps)
    : runStart(io, { ...picked.settings, webDir: settings.NIXIE_WEB_DIR ?? null }, deps));

  return exitCode;
}

interface CopyPaths {
  readonly dataPath: string;

  // Each null when its setting is unset.
  readonly filesDir: string | null;
  readonly rootKeyPath: string | null;
}

// Chooses the store's adapter, the clock and the ID source for a backup or a restore, which hold
// no host of their own.
function runCopyCommand(
  io: CommandIO,
  parsed: Exclude<CopyArgs, { kind: 'usage' }>,
  paths: CopyPaths,
): Promise<number> {
  const clock = io.clock ?? systemClock;

  if (parsed.kind === 'backup') {
    return runBackup({
      to: parsed.to,
      dataPath: paths.dataPath,
      filesDir: paths.filesDir,
      rootKeyPath: paths.rootKeyPath,
      socketPath: readSocketPath(paths.dataPath),
      send: io.fetch,
      print: io.print,
      hostDeadlineMs: HOST_BACKUP_TIMEOUT_MS,
      clock,
      ids: systemIDs,
      writeCopy: writeStoreCopy,
      checkFile: checkDataFile,
      openStore: (path) =>
        openSqliteStore(path, {
          onCommitHookError: (error) => {
            io.print(`warning: a commit hook failed: ${String(error)}`);
          },
        }),
    });
  }

  return runRestore({
    from: parsed.from,
    dataPath: paths.dataPath,
    filesDir: paths.filesDir,
    isConfirmed: parsed.isConfirmed,
    print: io.print,
    clock,
    ids: systemIDs,
    openLock: openWriterLock,
    openStore: openSqliteStore,
    writeCopy: writeStoreCopy,
    restoreCopy: restoreStoreCopy,
    copyFiles: COPY_FILES,
    writeMissingFiles,
    moveStore: renameSync,
  });
}

// The running host's socket for the operator's commands, beside the store it holds.
function readSocketPath(dataPath: string): string {
  return `${dataPath}.host.sock`;
}

// The operator's way to enrol a device: it works while other devices are signed in, so an owner
// who lost every device gets back in.
async function printOperatorCode(io: CommandIO, socketPath: string): Promise<number> {
  const requested = await requestOperatorCode(socketPath, io.fetch);

  if (requested.kind === 'not-running') {
    io.print(`refused not-running: no nixie answers at ${socketPath}; run nixie start first`);

    return 1;
  }

  if (requested.kind === 'failed') {
    io.print(`refused failed: nixie answered ${requested.detail}`);

    return 1;
  }

  io.print(
    `enrolment code ${requested.code}, works once until ${new Date(requested.expiresAtMs).toISOString()}`,
  );

  return 0;
}

async function runInstall(
  io: CommandIO,
  settings: NixieSettings,
  deps: NixieStartDeps,
): Promise<number> {
  const installed = await installNixieHost(settings, deps);

  if (installed.kind === 'refused') {
    io.print(`refused ${installed.reason}: ${installed.detail}`);

    return 1;
  }

  io.print(`installed ${settings.dataPath}`);

  return 0;
}

async function runStart(
  io: CommandIO,
  settings: NixieSettings & { readonly webDir: string | null },
  startDeps: NixieStartDeps,
): Promise<number> {
  const mountedSecrets = new Set<string>();

  const deps = { ...startDeps, mountedSecrets };

  // Hold the store before the model opens, so a refused store never reaches the sandbox runtime.
  const opened = await openInstalledStore(settings, deps);

  if (opened.kind === 'refused') {
    io.print(`refused ${opened.reason}: ${opened.detail}`);

    return 1;
  }

  const started = await openModel(io, settings, mountedSecrets);

  if (started.kind === 'failed') {
    await opened.store.close();

    io.print(
      `refused model: ${started.error}; check the NIXIE_MODEL, NIXIE_CODE_IMAGE and NIXIE_IMPD settings and their files, or unset NIXIE_MODEL_API to start nixie without a model`,
    );

    return 1;
  }

  const encoder = pickNixieEncoder(settings.encoderDir);

  const live = createLiveFeeds({
    clock: deps.clock,
    ids: deps.ids,
    printFailure: (line) => {
      io.print(`warning: ${line}`);
    },
  });

  const served =
    settings.serve === null
      ? null
      : openStartingServer(settings.serve, {
          clock: io.clock ?? systemClock,
          print: io.print,
          live,
        });

  if (served?.kind === 'failed') {
    await opened.store.close();

    io.print(`start failed at serve: ${served.error}`);

    return 1;
  }

  const printWorkerFailure = makeWorkerWarnings(io.print);
  const alivePath = `${settings.dataPath}.alive`;

  const outage = await readOutage(alivePath, deps.clock.now());

  const hosted = await openCopiedHost(opened.store, opened.keyRing, settings, {
    ...deps,
    deniedRanges: settings.deniedRanges,
    ...(outage === null ? {} : { outage }),
    onUpdate: makePreviewWriter(live),
    onWorkerFailure: printWorkerFailure,
    ...started.model,
    ...(encoder === null ? {} : { encoder }),
    ...(settings.filesDir === null
      ? {}
      : { fileStorage: createFolderStorage(openNodeFolder(settings.filesDir)) }),
  }).catch(async (error: unknown) => {
    await served?.server.stop();

    throw error;
  });

  if (hosted.kind === 'refused') {
    await served?.server.stop();

    io.print(`refused ${hosted.reason}: ${hosted.detail}`);

    const wayBack = await readWayBack(
      { dataPath: settings.dataPath, reason: hosted.reason },
      openSqliteStore,
    );

    if (wayBack !== null) {
      io.print(wayBack);
    }

    return 1;
  }

  const nixie = hosted.nixie;
  const socketPath = readSocketPath(settings.dataPath);

  // A backup copies the store this start holds, and holds its writes while it copies.
  const backup = async (folder: string) => {
    const written = await writeBackup(opened.store, {
      folder,
      dataPath: settings.dataPath,
      filesDir: settings.filesDir,
      rootKeyPath: settings.rootKeyPath,
      clock: deps.clock,
      ids: deps.ids,
      writeCopy: writeStoreCopy,
    });

    if (written.kind === 'written') {
      io.print(`backed up into ${folder}, holding writes for ${String(written.copyMs)} ms`);
    }

    return written;
  };

  const socket = openHostSocket(nixie, backup, socketPath);

  if (socket.kind === 'failed') {
    await served?.server.stop();
    await nixie.stop({ graceMs: 0 });

    io.print(`start failed at host-socket: ${socket.error}`);

    return 1;
  }

  const stopHeartbeat = startHeartbeat({
    path: alivePath,
    clock: deps.clock,
    onError: (error) => {
      io.print(
        `warning: could not write when nixie was last alive to ${alivePath}: ${String(error)}`,
      );
    },
  });

  served?.attach(nixie);
  io.print(`running ${settings.dataPath}`);

  if (served !== null) {
    io.print(`serving ${served.server.url}`);
  }

  await io.stopRequested;
  await stopHeartbeat();

  await served?.server.stop();
  await socket.socket.stop();

  const report = await nixie.stop({ graceMs: NIXIE_STOP_GRACE_MS });

  for (const error of report.errors) {
    io.print(`stop error: ${error}`);
  }

  for (const abandoned of report.abandoned) {
    io.print(`stop abandoned: ${abandoned}`);
  }

  io.print('stopped');

  return report.errors.length === 0 && report.abandoned.length === 0 ? 0 : 1;
}

type Opened<T> =
  | ({ readonly kind: 'open' } & T)
  | { readonly kind: 'failed'; readonly error: string };

// Opens the model from its settings, or none when no model is set. Its failure is the operator's to
// fix in the settings or their files, so it comes back as a value with the error's message.
async function openModel(
  io: CommandIO,
  settings: NixieSettings,
  mountedSecrets: Set<string>,
): Promise<Opened<{ model: Awaited<ReturnType<typeof openNixieModel>> }>> {
  if (settings.model === null) {
    return { kind: 'open', model: {} };
  }

  try {
    const model = await openNixieModel(settings.model, {
      openRuntime: io.openRuntime,
      readGuestScript: io.readGuestScript,
      send: io.fetch,
      mountedSecrets,
    });

    return { kind: 'open', model };
  } catch (error) {
    return { kind: 'failed', error: error instanceof Error ? error.message : String(error) };
  }
}

// The worker that waits for the sandbox host may try for days, so each of its reasons prints once.
function makeWorkerWarnings(print: CommandIO['print']): (failure: NixieWorkerFailure) => void {
  const printedReasons = new Set<string>();

  return (failure) => {
    if (failure.worker === SANDBOX_HOST_WORKER) {
      if (printedReasons.has(failure.reason)) {
        return;
      }

      printedReasons.add(failure.reason);
    }

    print(`worker warning: ${failure.worker}: ${failure.reason}`);
  };
}

function openHostSocket(
  nixie: NixieHost,
  backup: (folder: string) => Promise<BackupAnswer>,
  socketPath: string,
): Opened<{ socket: HostSocket }> {
  try {
    return { kind: 'open', socket: serveHostSocket(nixie.hostCommands, backup, socketPath) };
  } catch (error) {
    return { kind: 'failed', error: `${socketPath}: ${String(error)}` };
  }
}
