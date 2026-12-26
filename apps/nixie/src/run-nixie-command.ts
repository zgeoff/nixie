import type { HostAction } from '@heynixie/contract/host';
import { checkONNXEncoder } from '@heynixie/encoder-onnx';
import { listKeptInFolder } from '@heynixie/files';
import {
  readSocketPath,
  requestAction,
  requestBackup,
  requestExport,
  requestHealth,
  requestOperatorCode,
  requestStagedBackup,
} from '@heynixie/local-server';
import { createLog, toErrorFields } from '@heynixie/logger';
import {
  checkDataFile,
  isLockError,
  openSqliteStore,
  restoreBackup,
  writeBackup,
} from '@heynixie/store-sqlite';
import type { ReadVolume } from '@heynixie/store-sqlite';
import { isOneOf, systemClock } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { parseCopyArgs } from './backup/parse-copy-args.ts';
import type { CopyArgs } from './backup/parse-copy-args.ts';
import { runBackup } from './backup/run-backup.ts';
import { runRestore } from './backup/run-restore.ts';
import { runStageBackup } from './backup/run-stage-backup.ts';
import { readDeploymentSettings } from './config/read-deployment-settings.ts';
import { formatSandboxManifest } from './deployment/format-sandbox-manifest.ts';
import { formatOperatorCode } from './devices/format-operator-code.ts';
import { parseDevicesArgs } from './devices/parse-devices-args.ts';
import { runDevicesCommand } from './devices/run-devices-command.ts';
import { runScreenCodeCommand } from './devices/run-screen-code-command.ts';
import { parseExportArgs } from './export/parse-export-args.ts';
import { runExport } from './export/run-export.ts';
import { runHealth } from './health/run-health.ts';
import {
  HOST_ACTION_TIMEOUT_MS,
  HOST_BACKUP_TIMEOUT_MS,
  HOST_EXPORT_TIMEOUT_MS,
} from './host/constants.ts';
import { escapeControls } from './host/escape-controls.ts';
import { ACTION_COMMANDS, parseActionCommand } from './host/parse-action-command.ts';
import { requestTaskInterrupt } from './host/request-task-interrupt.ts';
import { runActionCommand } from './host/run-action-command.ts';
import { MEMORY_COMMANDS, parseMemoryArgs } from './memory/parse-memory-args.ts';
import { runMemoryCommand } from './memory/run-memory-command.ts';
import { parsePlaceArgs } from './places/parse-place-args.ts';
import { runPlaceCommand } from './places/run-place-command.ts';
import { parseRulesArgs } from './rules/parse-rules-args.ts';
import { runRulesCommand } from './rules/run-rules-command.ts';
import { parseSpendingArgs } from './spending/parse-spending-args.ts';
import { installNixieHost } from './start/install-nixie-host.ts';
import { makePlainLog } from './start/make-plain-log.ts';
import type { NixieModelPorts } from './start/open-nixie-model.ts';
import { pickNixieSettings } from './start/pick-nixie-settings.ts';
import type { NixieSettings } from './start/pick-nixie-settings.ts';
import { runNixieStart } from './start/run-nixie-start.ts';
import type { NixieStartDeps } from './start/start-nixie-host.ts';
import { systemIDs } from './start/system-ids.ts';
import type { MountedFiles } from './start/types.ts';
import type { NixieEnv } from './types.ts';

export interface CommandIO extends Pick<NixieModelPorts, 'openRuntime' | 'readGuestScript'> {
  readonly argv: readonly string[];
  readonly env: NixieEnv;

  // Reads the text of a file that a setting names, such as the model's key.
  readonly readText: MountedFiles['readText'];

  // the platform's fetch, which each command that asks a running nixie sends through
  readonly fetch: typeof fetch;

  // Makes the network of a start, for the test build alone. Left out, it reaches every public address.
  readonly openNetwork?: NixieStartDeps['openNetwork'];
  readonly print: (line: string, stream?: 'stderr') => void;

  // Resolves when the operator asks the running host to stop, such as on SIGTERM.
  readonly stopRequested: Promise<void>;

  // The clock the host and the served API read. Left out, the system clock.
  readonly clock?: Clock;

  // The origins on this machine where a tool server may be. The test build passes that of its own
  // stand-in. Left out, as nixie itself leaves it, there are none, and no setting adds one.
  readonly toolServerOrigins?: readonly string[];

  // Reads how full a disk is, for the test build alone. Left out, the system says.
  readonly readVolume?: ReadVolume;
}

const usage =
  'usage: nixie install | nixie start | nixie enrol-code [screen] | nixie backup --to <folder> | nixie stage-backup | nixie restore --from <folder> --yes | nixie export --to <file> | nixie places list | nixie places mark-known <place> [--name <name>] | nixie places unmark <place ID> | nixie health [--live] | nixie rules list | nixie proposals list | nixie proposals approve <id> | nixie proposals reject <id> [--reason <text>] | nixie mandates list | nixie mandates end <id> | nixie spending [--charges <tool> [--period day|week|month]] | nixie sessions | nixie session-label <session_id> <label> | nixie passkeys [revoke <passkey_id>] | nixie memory-show <item ID> | nixie memory-edit <item ID>@<version> --text <text> | nixie memory-retire <item ID>@<version> | nixie memory-restore <item ID>@<version> | nixie memory-forget <item ID>@<version> | nixie memory-pin <item ID> | nixie memory-unpin <item ID> | nixie reset --only memories --yes | nixie sandbox-manifest | nixie pause | nixie resume | nixie recovery | nixie task-pause <id> | nixie task-resume <id> | nixie task-interrupt <id> | nixie task-stop <id>, with NIXIE_DATA_PATH and NIXIE_ROOT_KEY_PATH set, as any setting is, by a variable or in the YAML file that NIXIE_CONFIG_PATH names;to serve the API and web client, set NIXIE_PORT, and NIXIE_WEB_DIR as needed; nixie listens on this machine alone until NIXIE_LISTEN names another IP address, such as 0.0.0.0 in a container, and then NIXIE_ORIGIN must hold the https address your browser opens; then sign a browser in with a code from nixie enrol-code; NIXIE_OWNER_ZONE (default UTC) sets the zone nixie reads times in until a message of yours brings another; NIXIE_OWNER_NAME is the name the model calls you, and NIXIE_WAKE_AFTER, a duration such as 15m, wakes the idle conversation; NIXIE_NOTEBOOK_MAX_NOTES (default 250) sets how many notes the notebook holds, and NIXIE_NOTEBOOK_NOTE_CHARS (default 50000) the most characters of one; NIXIE_ENCODER_DIR names the folder of the search model, which nixie check-encoder checks; without it, start searches by keywords alone; NIXIE_BACKUP_DIR names the folder that nixie shares with the backup job, and NIXIE_BACKUP_EVERY (default 1h, or off) how often nixie backs itself up there';

const COMMANDS = [
  'install',
  'start',
  'enrol-code',
  'check-encoder',
  'backup',
  'stage-backup',
  'restore',
  'export',
  'places',
  'health',
  'sessions',
  'session-label',
  'passkeys',
  'rules',
  'proposals',
  'mandates',
  'spending',
  ...MEMORY_COMMANDS,
  'sandbox-manifest',
  ...ACTION_COMMANDS,
] as const;

// These list and change the signed-in browsers and the passkeys.
const DEVICES_COMMANDS = ['sessions', 'session-label', 'passkeys'] as const;

// These read the rest of the command line themselves.
const FLAG_COMMANDS = [
  'enrol-code',
  'backup',
  'restore',
  'export',
  'places',
  'health',
  'rules',
  'proposals',
  'mandates',
  'spending',
  ...MEMORY_COMMANDS,
  ...DEVICES_COMMANDS,
  ...ACTION_COMMANDS,
] as const;

// These go on past a refused setting, because you may need them to get back in.
const LENIENT_COMMANDS = [
  'enrol-code',
  'check-encoder',
  'health',
  ...DEVICES_COMMANDS,
  ...ACTION_COMMANDS,
] as const;

// Returns the process exit code: 0 done, 1 refused, failed or stopped with an error, 2 a usage
// mistake.
export async function runNixieCommand(io: CommandIO): Promise<number> {
  const [command, ...args] = io.argv;

  if (
    command === undefined ||
    !isOneOf(command, COMMANDS) ||
    (args.length > 0 && !isOneOf(command, FLAG_COMMANDS))
  ) {
    io.print(usage);

    return 2;
  }

  const read = await readDeploymentSettings(io.env, io.readText);

  if (read.kind === 'refused') {
    // A deployment reads the one line that health prints, and the start already told of the setting.
    const lines =
      command === 'health' && read.settings.NIXIE_DATA_PATH !== undefined ? [] : read.lines;

    for (const line of lines) {
      io.print(escapeControls(line));
    }

    if (!isOneOf(command, LENIENT_COMMANDS)) {
      return 1;
    }
  }

  const settings = read.settings;

  if (command === 'sandbox-manifest') {
    io.print(formatSandboxManifest(settings));

    return 0;
  }

  if (isOneOf(command, ACTION_COMMANDS)) {
    const action = parseActionCommand(command, args);
    const dataPath = settings.NIXIE_DATA_PATH;

    if (action === null || dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    const socketPath = readSocketPath(dataPath);

    const request = (asked: HostAction) =>
      requestAction(socketPath, io.fetch, asked, HOST_ACTION_TIMEOUT_MS);

    return runActionCommand({
      socketPath,
      print: io.print,
      requestAction: () =>
        command === 'task-interrupt' ? requestTaskInterrupt(request, action) : request(action),
    });
  }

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
      backupDir: settings.NIXIE_BACKUP_DIR ?? null,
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

    const socketPath = readSocketPath(dataPath);

    return runExport({
      to: parsed.to,
      socketPath,
      print: io.print,
      requestExport: (path) => requestExport(socketPath, io.fetch, path, HOST_EXPORT_TIMEOUT_MS),
    });
  }

  if (isOneOf(command, DEVICES_COMMANDS)) {
    const parsed = parseDevicesArgs(command, args);
    const dataPath = settings.NIXIE_DATA_PATH;

    if (dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    const socketPath = readSocketPath(dataPath);

    return runDevicesCommand({
      parsed,
      socketPath,
      requestAction: (action) =>
        requestAction(socketPath, io.fetch, action, HOST_ACTION_TIMEOUT_MS),
      print: io.print,
    });
  }

  if (command === 'places') {
    const parsed = parsePlaceArgs(args);
    const dataPath = settings.NIXIE_DATA_PATH;

    if (parsed.kind === 'usage' || dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    const socketPath = readSocketPath(dataPath);

    return runPlaceCommand({
      socketPath,
      print: io.print,
      command: parsed.command,
      requestAction: (action) =>
        requestAction(socketPath, io.fetch, action, HOST_ACTION_TIMEOUT_MS),
    });
  }

  if (command === 'rules' || command === 'proposals' || command === 'mandates') {
    const parsed = parseRulesArgs(command, args);
    const dataPath = settings.NIXIE_DATA_PATH;

    if (parsed.kind === 'usage' || dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    const socketPath = readSocketPath(dataPath);

    return runRulesCommand({
      args: parsed,
      socketPath,
      print: io.print,
      requestAction: (action) =>
        requestAction(socketPath, io.fetch, action, HOST_ACTION_TIMEOUT_MS),
    });
  }

  if (isOneOf(command, MEMORY_COMMANDS)) {
    const parsed = parseMemoryArgs(command, args);
    const dataPath = settings.NIXIE_DATA_PATH;

    if (parsed.kind === 'usage' || dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    const socketPath = readSocketPath(dataPath);

    return runMemoryCommand({
      args: parsed,
      stopRequested: io.stopRequested,
      socketPath,
      print: io.print,
      requestAction: (action) =>
        requestAction(socketPath, io.fetch, action, HOST_ACTION_TIMEOUT_MS),
    });
  }

  if (command === 'health') {
    const dataPath = settings.NIXIE_DATA_PATH;
    const isLiveOnly = args.length === 1 && args[0] === '--live';

    if ((args.length > 0 && !isLiveOnly) || dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    return runHealth({
      requestHealth: (socketPath) => requestHealth(socketPath, io.fetch),
      socketPath: readSocketPath(dataPath),
      isLiveOnly,
      print: io.print,
    });
  }

  if (command === 'spending') {
    const action = parseSpendingArgs(args);
    const dataPath = settings.NIXIE_DATA_PATH;

    if (action === null || dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    const socketPath = readSocketPath(dataPath);

    return runActionCommand({
      socketPath,
      print: io.print,
      requestAction: () => requestAction(socketPath, io.fetch, action, HOST_ACTION_TIMEOUT_MS),
    });
  }

  if (command === 'check-encoder') {
    const encoderDir = settings.NIXIE_ENCODER_DIR;

    if (encoderDir === undefined) {
      io.print(usage);

      return 2;
    }

    return runEncoderCheck(encoderDir, io.print);
  }

  if (command === 'stage-backup') {
    const dataPath = settings.NIXIE_DATA_PATH;

    if (dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    const socketPath = readSocketPath(dataPath);

    return runStageBackup({
      socketPath,
      print: io.print,
      requestStagedBackup: () => requestStagedBackup(socketPath, io.fetch),
    });
  }

  if (command === 'enrol-code') {
    const isForScreen = args.length === 1 && args[0] === 'screen';

    if (args.length > 0 && !isForScreen) {
      io.print('nixie enrol-code takes no argument, or the word screen');

      return 2;
    }

    const dataPath = settings.NIXIE_DATA_PATH;

    if (dataPath === undefined) {
      io.print(usage);

      return 2;
    }

    const socketPath = readSocketPath(dataPath);

    return isForScreen
      ? runScreenCodeCommand({
          socketPath,
          print: io.print,
          requestAction: (action) =>
            requestAction(socketPath, io.fetch, action, HOST_ACTION_TIMEOUT_MS),
        })
      : printOperatorCode(io, socketPath);
  }

  const clock = io.clock ?? systemClock;

  const log = createLog({
    // print ends each line itself.
    write: (text) => {
      io.print(escapeControls(text.trimEnd()));
    },
    clock,
    level: settings.NIXIE_LOG_LEVEL ?? 'info',
  });

  if (command === 'start') {
    for (const unknown of read.unknownKeys) {
      log('config.unknown_key', { ...unknown }, 'warn');
    }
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

  if (command === 'install') {
    return runInstall(io, picked.settings, { clock, ids: systemIDs, log: makePlainLog(io.print) });
  }

  const webDir = settings.NIXIE_WEB_DIR ?? null;
  const backupDir = settings.NIXIE_BACKUP_DIR ?? null;

  try {
    const deps = { clock, ids: systemIDs, log };

    return await runNixieStart(io, { ...picked.settings, webDir, backupDir }, deps);
  } catch (error) {
    // Left to the runtime, it would print the error's message.
    log('nixie.failed', { ...toErrorFields(error) }, 'error');

    return 1;
  }
}

interface CopyPaths {
  readonly dataPath: string;

  // Each null when its setting is unset.
  readonly filesDir: string | null;
  readonly backupDir: string | null;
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
    const socketPath = readSocketPath(paths.dataPath);

    return runBackup({
      to: parsed.to,
      dataPath: paths.dataPath,
      filesDir: paths.filesDir,
      backupDir: paths.backupDir,
      rootKeyPath: paths.rootKeyPath,
      socketPath,
      print: io.print,
      requestBackup: (folder, deadlineMs) =>
        requestBackup(socketPath, io.fetch, folder, deadlineMs),
      hostDeadlineMs: HOST_BACKUP_TIMEOUT_MS,
      clock,
      ids: systemIDs,
      checkFile: checkDataFile,
      openStore: (path) => openSqliteStore(path, { log: makePlainLog(io.print) }),
      writeBackup,
      isLockError,
      listKeptFiles: listKeptInFolder,
    });
  }

  return runRestore({
    from: parsed.from,
    dataPath: paths.dataPath,
    filesDir: paths.filesDir,
    backupDir: paths.backupDir,
    rootKeyPath: paths.rootKeyPath,
    isConfirmed: parsed.isConfirmed,
    print: io.print,
    log: makePlainLog(io.print),
    clock,
    ids: systemIDs,
    restore: restoreBackup,
  });
}

async function runEncoderCheck(encoderDir: string, print: CommandIO['print']): Promise<number> {
  const checked = await checkONNXEncoder(encoderDir);

  return match(checked)
    .with({ kind: 'refused' }, (refused) => {
      print(`refused encoder: ${refused.detail}`);

      return 1;
    })
    .with({ kind: 'works' }, (works) => {
      print(
        `the encoder in ${encoderDir} encoded a query as ${String(works.width)} numbers and matched it by meaning`,
      );

      return 0;
    })
    .exhaustive();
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

  io.print(formatOperatorCode(requested));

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
