import { createFolderStorage } from '@heynixie/files';
import { createLiveFeeds } from '@heynixie/http-surface';
import type { LiveFeeds } from '@heynixie/http-surface';
import { serveStarting } from '@heynixie/local-server';
import type { Listening } from '@heynixie/local-server';
import { SANDBOX_HOST_WORKER } from '@heynixie/sandboxes';
import type { Store } from '@heynixie/storage';
import {
  checkDataFile,
  openInstalledStore,
  openSqliteStore,
  writeStoreCopy,
} from '@heynixie/store-sqlite';
import { toSettledResult } from '@zgeoff/std';
import { readWayBack } from '../backup/read-way-back.ts';
import { writeBackup } from '../backup/write-backup.ts';
import { openNodeFolder } from '../files/open-node-folder.ts';
import { openHostCommands } from '../host/open-host-commands.ts';
import { readSocketPath } from '../host/read-socket-path.ts';
import { makePreviewWriter } from '../loop/make-preview-writer.ts';
import { readOutage } from '../outage/read-outage.ts';
import { startHeartbeat } from '../outage/start-heartbeat.ts';
import type { CommandIO } from '../run-nixie-command.ts';
import { serveWeb } from '../serve/serve-web.ts';
import { startStoreWatch } from '../serve/start-store-watch.ts';
import type { NixieWorkerFailure } from './build-nixie.ts';
import { NIXIE_STOP_GRACE_MS } from './constants.ts';
import { openCopiedHost } from './open-copied-host.ts';
import type { NixieHost } from './open-nixie-host.ts';
import { openNixieModel } from './open-nixie-model.ts';
import { pickNixieEncoder } from './pick-nixie-encoder.ts';
import type { NixieSettings } from './pick-nixie-settings.ts';
import type { NixieStartDeps } from './start-nixie-host.ts';

export interface StartSettings extends NixieSettings {
  readonly webDir: string | null;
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
  const issue = checkDataFile(settings.dataPath);

  if (issue !== null) {
    printRefusal(io, issue);

    return 1;
  }

  const served = await serveStarting({
    // Passkeys and limits on who may listen are not built, so nothing outside the machine may reach it.
    listen: settings.serve === null ? null : { hostname: '127.0.0.1', port: settings.serve.port },
    webDir: settings.webDir,
    socketPath: readSocketPath(settings.dataPath),
    clock: deps.clock,
  });

  if (served.kind === 'refused') {
    printRefusal(io, served);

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

  for (const error of report.errors) {
    io.print(`stop error: ${error}`);
  }

  for (const abandoned of report.abandoned) {
    io.print(`stop abandoned: ${abandoned}`);
  }

  io.print('stopped');

  return report.errors.length === 0 && report.abandoned.length === 0 ? 0 : 1;
}

interface Refusal {
  readonly reason: string;
  readonly detail: string;
}

function printRefusal(io: CommandIO, refusal: Refusal): void {
  io.print(`refused ${refusal.reason}: ${refusal.detail}`);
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
    printFailure: (line) => {
      io.print(`warning: ${line}`);
    },
  });

  const opened = await openHost(io, settings, deps, live);

  if (opened === null) {
    return null;
  }

  try {
    return await runUntilStopped(io, settings, { ...opened, deps, listening, live });
  } catch (error) {
    await toSettledResult(opened.nixie.stop({ graceMs: 0 }));

    throw error;
  }
}

interface OpenHost {
  readonly store: Store;
  readonly nixie: NixieHost;
}

// Opens the store and the host on it, or prints why not and returns null, with the store closed.
async function openHost(
  io: CommandIO,
  settings: StartSettings,
  startDeps: NixieStartDeps,
  live: LiveFeeds,
): Promise<OpenHost | null> {
  const mountedSecrets = new Set<string>();

  const deps = { ...startDeps, mountedSecrets };

  const outage = await readOutage(readAlivePath(settings.dataPath), deps.clock.now());

  // Hold the store before the model opens, so a refused store never reaches the sandbox runtime.
  const opened = await openInstalledStore(settings, deps);

  if (opened.kind === 'refused') {
    printRefusal(io, opened);

    return null;
  }

  const started = await openModel(io, settings, mountedSecrets);

  if (started.kind === 'failed') {
    await opened.store.close();

    io.print(
      `refused model: ${started.error}; check the NIXIE_MODEL, NIXIE_CODE_IMAGE and NIXIE_IMPD settings and their files, or unset NIXIE_MODEL_API to start nixie without a model`,
    );

    return null;
  }

  const encoder = pickNixieEncoder(settings.encoderDir);

  // Closes the store itself when it refuses or throws.
  const hosted = await openCopiedHost(opened.store, opened.keyRing, settings, {
    ...deps,
    deniedRanges: settings.deniedRanges,
    ...(outage === null ? {} : { outage }),
    onUpdate: makePreviewWriter(live),
    onWorkerFailure: makeWorkerWarnings(io.print),
    ...started.model,
    ...(encoder === null ? {} : { encoder }),
    ...(settings.filesDir === null
      ? {}
      : { fileStorage: createFolderStorage(openNodeFolder(settings.filesDir)) }),
  });

  if (hosted.kind === 'refused') {
    printRefusal(io, hosted);

    const wayBack = await readWayBack(
      { dataPath: settings.dataPath, reason: hosted.reason },
      openSqliteStore,
    );

    if (wayBack !== null) {
      io.print(wayBack);
    }

    return null;
  }

  return { store: opened.store, nixie: hosted.nixie };
}

// The file that holds when nixie was last alive.
function readAlivePath(dataPath: string): string {
  return `${dataPath}.alive`;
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

interface RunningParts extends OpenHost {
  readonly deps: NixieStartDeps;
  readonly listening: Listening;
  readonly live: LiveFeeds;
}

// Serves the host until the operator asks it to stop, then stops it: first what comes in, then the work.
async function runUntilStopped(
  io: CommandIO,
  settings: StartSettings,
  running: RunningParts,
): Promise<StopReport> {
  const nixie = running.nixie;
  const listening = running.listening;
  const deps = running.deps;
  const alivePath = readAlivePath(settings.dataPath);

  const watch = await startStoreWatch({
    readHeadSeq: () => nixie.host.readHeadSeq(),
    clock: deps.clock,
  });

  // A backup copies the store this start holds, and holds its writes while it copies.
  const backup = async (folder: string) => {
    const written = await writeBackup(running.store, {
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

  listening.attach({
    web: serveWeb(nixie, { clock: deps.clock, print: io.print, live: running.live }),
    health: watch.health,
    commands: openHostCommands(nixie.hostCommands, backup),
  });

  const stopHeartbeat = startHeartbeat({
    path: alivePath,
    clock: deps.clock,
    onError: (error) => {
      io.print(
        `warning: could not write when nixie was last alive to ${alivePath}: ${String(error)}`,
      );
    },
  });

  // Also when a line can't be printed, so neither loop outlives the store.
  try {
    io.print(`running ${settings.dataPath}`);

    if (listening.port !== null) {
      const url = `http://localhost:${String(listening.port)}`;

      io.print(JSON.stringify({ event: 'nixie.serving', url }));
    }

    await io.stopRequested;
  } finally {
    // First the two that can't fail, so a heartbeat that ends badly leaves neither behind.
    listening.endRequests();
    watch.stop();

    await stopHeartbeat();
  }

  return nixie.stop({ graceMs: NIXIE_STOP_GRACE_MS });
}
