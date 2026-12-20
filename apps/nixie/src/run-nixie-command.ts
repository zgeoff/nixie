import { systemClock } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { parseNixieEnv } from './config/parse-nixie-env.ts';
import { checkNixieEncoder } from './encoder/check-nixie-encoder.ts';
import { requestOperatorCode } from './host/request-operator-code.ts';
import { serveHostSocket } from './host/serve-host-socket.ts';
import type { HostSocket } from './host/serve-host-socket.ts';
import { makePreviewRelay } from './loop/make-preview-relay.ts';
import type { PreviewRelay } from './loop/make-preview-relay.ts';
import { pickModelHostDeps } from './model-guest/pick-model-host-deps.ts';
import { startModelFromSettings } from './model-guest/start-model-from-settings.ts';
import type { ModelFromSettings, ModelHostPorts } from './model-guest/start-model-from-settings.ts';
import { pickNixieEncoder } from './search/pick-nixie-encoder.ts';
import { serveNixie } from './serve/serve-nixie.ts';
import type { NixieServer } from './serve/serve-nixie.ts';
import { installNixieHost } from './start/install-nixie-host.ts';
import { openNixieHost } from './start/open-nixie-host.ts';
import type { NixieHost } from './start/open-nixie-host.ts';
import { openNixieStore } from './start/open-nixie-store.ts';
import { pickNixieSettings } from './start/pick-nixie-settings.ts';
import type { NixieServeSettings, NixieSettings } from './start/pick-nixie-settings.ts';
import type { NixieStartDeps } from './start/start-nixie-host.ts';
import { systemIDs } from './start/system-ids.ts';
import { createHTTPTransport } from './transport/create-http-transport.ts';
import type { NixieEnv } from './types.ts';

export interface CommandIO {
  readonly argv: readonly string[];
  readonly env: NixieEnv;

  // the platform's fetch, which the operator code sends through
  readonly fetch: typeof fetch;
  readonly print: (line: string) => void;

  // Resolves when the operator asks the running host to stop, such as on SIGTERM.
  readonly stopRequested: Promise<void>;

  // Where the model's sandboxes and guest come from. Left out, the operator's impd and the guest
  // the release build writes.
  readonly modelPorts?: ModelHostPorts;

  // The clock the host and the served API read. Left out, the system clock.
  readonly clock?: Clock;
}

const usage =
  'usage: nixie install | nixie start | nixie enrol-code, with NIXIE_DATA_PATH and NIXIE_ROOT_KEY_PATH set; to serve the API and web client on loopback, set NIXIE_PORT (in a container, reach it on the host network) and NIXIE_WEB_DIR as needed, then sign a browser in with a code from nixie enrol-code; NIXIE_OWNER_ZONE (default UTC) sets the zone your rules read the time in; NIXIE_OWNER_NAME is the name the model calls you, and NIXIE_WAKE_AFTER, a duration such as 15m, wakes the idle conversation; NIXIE_ENCODER_DIR names the folder of the search model, which nixie check-encoder checks; without it, start searches by keywords alone';

// Returns the process exit code: 0 done, 1 refused, failed or stopped with an error, 2 a usage
// mistake.
export async function runNixieCommand(io: CommandIO): Promise<number> {
  const [command] = io.argv;

  if (io.argv.length !== 1 || command === undefined) {
    io.print(usage);

    return 2;
  }

  const settings = parseNixieEnv(io.env);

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

  if (command !== 'install' && command !== 'start') {
    io.print(usage);

    return 2;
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
    : runStart(io, picked.settings, deps));

  return exitCode;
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

// The running host's socket for the operator's commands, beside the store it holds.
function readSocketPath(dataPath: string): string {
  return `${dataPath}.host.sock`;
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
  settings: NixieSettings,
  deps: NixieStartDeps,
): Promise<number> {
  // Hold the store before the model starts, so a refused store never reaches impd and a second
  // start never meets the running start's model broker.
  const opened = await openNixieStore(settings, deps);

  if (opened.kind === 'refused') {
    io.print(`refused ${opened.reason}: ${opened.detail}`);

    return 1;
  }

  const started = await startModel(io, settings);

  if (started.kind === 'failed') {
    await opened.store.close();

    io.print(
      `refused model: ${started.error}; check the NIXIE_MODEL, NIXIE_CODE_IMAGE and NIXIE_IMPD settings and their files, or unset NIXIE_MODEL_API to start nixie without a model`,
    );

    return 1;
  }

  const model = started.model;
  const encoder = pickNixieEncoder(settings.encoderDir);
  const previews = makePreviewRelay();

  const hosted = await openNixieHost(
    opened.store,
    opened.keyRing,
    { ...settings, mode: 'start' },
    {
      ...deps,
      onUpdate: previews.writeUpdate,
      ...pickModelHostDeps(model),
      ...(encoder === null ? {} : { encoder }),
    },
  ).catch(async (error: unknown) => {
    await model?.stop();

    throw error;
  });

  if (hosted.kind === 'refused') {
    await model?.stop();

    io.print(`refused ${hosted.reason}: ${hosted.detail}`);

    return 1;
  }

  const nixie = hosted.nixie;

  const claimed = await claimModel(model, nixie.installationID);

  if (claimed.kind === 'failed') {
    await nixie.stop();
    await model?.stop();

    io.print(`start failed at claim: ${claimed.error}`);

    return 1;
  }

  const socketPath = readSocketPath(settings.dataPath);
  const socket = openHostSocket(nixie, socketPath);

  if (socket.kind === 'failed') {
    await nixie.stop();
    await model?.stop();

    io.print(`start failed at host-socket: ${socket.error}`);

    return 1;
  }

  const served =
    settings.serve === null
      ? null
      : openServer(nixie, settings.serve, {
          clock: io.clock ?? systemClock,
          print: io.print,
          previews,
        });

  if (served?.kind === 'failed') {
    await socket.socket.stop();
    await nixie.stop();
    await model?.stop();

    io.print(`start failed at serve: ${served.error}`);

    return 1;
  }

  io.print(`running ${settings.dataPath}`);

  if (served !== null) {
    io.print(`serving ${served.server.url}`);
  }

  await io.stopRequested;

  await served?.server.stop();
  await socket.socket.stop();

  const report = await nixie.stop();

  await model?.stop();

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

// Starts the model from its settings, or none when no model is set. Its failure is the operator's to
// fix in the settings or their files, so it comes back as a value with the error's message.
async function startModel(
  io: CommandIO,
  settings: NixieSettings,
): Promise<Opened<{ model: ModelFromSettings | null }>> {
  if (settings.model === null) {
    return { kind: 'open', model: null };
  }

  try {
    const model = await startModelFromSettings(settings.model, settings.dataPath, {
      onFailure: (failure) => {
        io.print(
          `model warning: could not ${failure.action} the guest sandbox ${failure.sessionID}: ${String(failure.error)}`,
        );
      },
      send: io.fetch,
      ...(io.modelPorts === undefined ? {} : { ports: io.modelPorts }),
    });

    return { kind: 'open', model };
  } catch (error) {
    return { kind: 'failed', error: error instanceof Error ? error.message : String(error) };
  }
}

// Names the installation to the model once the host holds its store, which removes the sandboxes
// its own last run left.
async function claimModel(
  model: ModelFromSettings | null,
  installationID: string,
): Promise<Opened<object>> {
  try {
    await model?.claim(installationID);

    return { kind: 'open' };
  } catch (error) {
    return { kind: 'failed', error: String(error) };
  }
}

function openHostSocket(nixie: NixieHost, socketPath: string): Opened<{ socket: HostSocket }> {
  try {
    return { kind: 'open', socket: serveHostSocket(nixie.hostCodes, socketPath) };
  } catch (error) {
    return { kind: 'failed', error: `${socketPath}: ${String(error)}` };
  }
}

// How often an open live stream checks its session again, so a revoke reaches it.
const SESSION_RECHECK_MS = 30_000;

interface ServerIO {
  readonly clock: Clock;
  readonly print: (line: string) => void;

  // Where the loop's updates arrive; the served live stream carries the conversation's.
  readonly previews: PreviewRelay;
}

function openServer(
  nixie: NixieHost,
  serve: NixieServeSettings,
  io: ServerIO,
): Opened<{ server: NixieServer }> {
  const api = createHTTPTransport({
    you: nixie.you,
    actor: nixie.actors.owner,
    sessions: nixie.sessions,
    readHeadSeq: () => nixie.host.readHeadSeq(),
    verifyPresence: null,
    clock: io.clock,
    sessionRecheckMs: SESSION_RECHECK_MS,
    printFailure: (line) => {
      io.print(`warning: ${line}`);
    },
  });

  try {
    const server = serveNixie({
      api,
      readHeadSeq: () => nixie.host.readHeadSeq(),
      clock: io.clock,
      ...serve,
    });

    io.previews.connect(api.writePreview);

    return { kind: 'open', server };
  } catch (error) {
    return { kind: 'failed', error: `port ${String(serve.port)}: ${String(error)}` };
  }
}
