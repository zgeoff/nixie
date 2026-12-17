import { isTimeZone } from '@heynixie/tasks';
import { parseDuration } from './config/parse-duration.ts';
import { checkNixieEncoder } from './encoder/check-nixie-encoder.ts';
import { requestOperatorCode } from './host/request-operator-code.ts';
import { serveHostSocket } from './host/serve-host-socket.ts';
import type { HostSocket } from './host/serve-host-socket.ts';
import { installNixie } from './install-nixie.ts';
import { pickModelSettings } from './model-guest/pick-model-settings.ts';
import { startModelFromSettings } from './model-guest/start-model-from-settings.ts';
import type { ModelFromSettings, ModelHostPorts } from './model-guest/start-model-from-settings.ts';
import type { NixieConfig, NixieServeConfig } from './nixie-config.ts';
import { NO_RULES_WARNING } from './rules/constants.ts';
import { readRuleFiles } from './rules/read-rule-files.ts';
import type { NixieRule } from './rules/types.ts';
import { startNixie } from './start-nixie.ts';
import type { NixieRunning } from './start-nixie.ts';

export interface CommandIO {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly print: (line: string) => void;

  // the platform's fetch, which the operator code and the model's API calls send through
  readonly fetch: typeof fetch;

  // Resolves when the operator asks the running host to stop, such as on SIGTERM.
  readonly stopRequested: Promise<void>;

  // the sandboxes and guest a model runs on, in place of the operator's impd and the bundled guest
  readonly modelPorts?: ModelHostPorts;
}

const usage =
  'usage: nixie install | nixie start | nixie enrol-code, with NIXIE_DATA_PATH and NIXIE_ROOT_KEY_PATH set; to serve the API and web client on loopback, set NIXIE_PORT (default 8080; in a container, reach it on the host network) and NIXIE_WEB_DIR as needed, then sign a browser in with a code from nixie enrol-code; NIXIE_OWNER_ZONE (default UTC) sets the zone of task schedules, NIXIE_DEFINITIONS_DIR and NIXIE_OWNER_NAME shape the prompt the model gets, and NIXIE_WAKE_AFTER, a duration such as 15m, wakes the idle conversation; NIXIE_MODEL_API turns the model on, with NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_CREDENTIAL (default api_key), NIXIE_MODEL_KEY_PATH, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH and NIXIE_MODEL_IMAGE, and NIXIE_CODE_IMAGE, pinned by its digest, lets the model run code; nixie check-encoder, with NIXIE_ENCODER_DIR set';

const commands: ReadonlySet<string> = new Set(['install', 'start', 'enrol-code']);

// Returns the process exit code: 0 done, 1 refused, failed or stopped with cleanup pending, 2 a
// usage mistake.
export async function runNixieCommand(io: CommandIO): Promise<number> {
  const dataPath = io.env['NIXIE_DATA_PATH'];
  const rootKeyPath = io.env['NIXIE_ROOT_KEY_PATH'];
  const [command] = io.argv;

  if (command === 'check-encoder' && io.argv.length === 1) {
    const checkedDir = readSetting(io.env, 'NIXIE_ENCODER_DIR');

    if (checkedDir === undefined) {
      io.print(usage);

      return 2;
    }

    return checkNixieEncoder(checkedDir, io.print);
  }

  if (
    dataPath === undefined ||
    rootKeyPath === undefined ||
    io.argv.length !== 1 ||
    command === undefined ||
    !commands.has(command)
  ) {
    io.print(usage);

    return 2;
  }

  // The running host's socket for the operator's commands, beside the store it holds.
  const socketPath = `${dataPath}.host.sock`;

  if (command === 'enrol-code') {
    return printOperatorCode(io, socketPath);
  }

  // A deployment that still names an owner token would otherwise start headless without a word.
  if (command === 'start' && readSetting(io.env, 'NIXIE_OWNER_TOKEN_PATH') !== undefined) {
    io.print(
      'refused owner-token: nixie signs browsers in with enrolment codes now; unset NIXIE_OWNER_TOKEN_PATH, set NIXIE_PORT to serve, and run nixie enrol-code for a code',
    );

    return 1;
  }

  const encoderDir = readSetting(io.env, 'NIXIE_ENCODER_DIR');

  // only start serves, so a bad NIXIE_PORT never stops an install
  const serve = command === 'start' ? readServeConfig(io.env) : undefined;

  if (serve === 'invalid-port') {
    io.print(`${usage}; NIXIE_PORT must be a port number`);

    return 2;
  }

  const ownerZone = readSetting(io.env, 'NIXIE_OWNER_ZONE');

  if (ownerZone !== undefined && !isTimeZone(ownerZone)) {
    io.print(`${usage}; NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney`);

    return 2;
  }

  const wakeAfter = readSetting(io.env, 'NIXIE_WAKE_AFTER');
  const wakeAfterMs = wakeAfter === undefined ? undefined : parseDuration(wakeAfter);

  if (wakeAfterMs === null) {
    io.print(`${usage}; NIXIE_WAKE_AFTER must be a duration such as 500ms, 5s, 10m or 24h`);

    return 2;
  }

  const config: NixieConfig = {
    dataPath,
    rootKeyPath,
    ...(encoderDir === undefined ? {} : { encoderDir }),
    ...(serve === undefined ? {} : { serve }),
    ...(ownerZone === undefined ? {} : { ownerZone }),
    ...(wakeAfterMs === undefined ? {} : { wakeAfterMs }),
    ...readPromptConfig(io.env),
  };

  if (command === 'install') {
    const installed = installNixie(config);

    const line =
      installed.kind === 'installed'
        ? `installed ${installed.installationID}`
        : `refused ${installed.reason}: ${installed.detail}`;

    io.print(line);

    return installed.kind === 'installed' ? 0 : 1;
  }

  if (wakeAfterMs !== undefined && readSetting(io.env, 'NIXIE_MODEL_API') === undefined) {
    io.print(
      `${usage}; NIXIE_WAKE_AFTER wakes the model, so set NIXIE_MODEL_API and the model's settings too, or unset NIXIE_WAKE_AFTER`,
    );

    return 2;
  }

  const modelSettings = pickModelSettings(io.env);

  if (modelSettings.kind === 'invalid') {
    io.print(`${usage}; ${modelSettings.issue}`);

    return 2;
  }

  const rules = readRules(io);

  if (rules === null) {
    return 1;
  }

  let model: ModelFromSettings | undefined;

  if (modelSettings.kind === 'set') {
    try {
      model = await startModelFromSettings(modelSettings.settings, dataPath, {
        onFailure: (failure) => {
          io.print(
            `model sandbox ${failure.sessionID} failed to ${failure.action}: ${String(failure.error)}`,
          );
        },
        send: io.fetch,
        ...(io.modelPorts === undefined ? {} : { ports: io.modelPorts }),
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);

      io.print(
        `refused model: ${detail}; check the NIXIE_MODEL, NIXIE_CODE_IMAGE and NIXIE_IMPD settings and their files, or unset NIXIE_MODEL_API to start nixie without a model`,
      );

      return 1;
    }
  }

  const code = model?.code ?? null;

  const deps = {
    ...(model === undefined ? {} : { model: model.model, claimSandboxes: model.claim }),
    ...(code === null ? {} : { code }),
  };

  const started = await startNixie({ ...config, rules }, deps);

  if (started.kind === 'failed') {
    await model?.stop();

    io.print(`start failed at ${started.step}: ${started.error}`);

    return 1;
  }

  const hostSocket = openHostSocket(started, socketPath);

  if (hostSocket.kind === 'failed') {
    await started.stop();

    io.print(`start failed at host-socket: ${hostSocket.error}`);

    return 1;
  }

  io.print(`running ${started.installationID}`);

  for (const warning of started.warnings) {
    io.print(`warning: ${warning}`);
  }

  if (started.url !== null) {
    io.print(`serving ${started.url}`);
  }

  await io.stopRequested;

  await hostSocket.socket.stop();

  const shutdown = await started.stop();

  await model?.stop();

  io.print(`stopped; closed ${shutdown.closed.join(', ')}`);

  const cleanup = started.cleanup();

  if (cleanup.kind === 'pending') {
    io.print(
      `cleanup pending: forgotten bytes may remain in ${dataPath} until the next start (${cleanup.lastError})`,
    );
  }

  const isClean =
    shutdown.errors.length === 0 && shutdown.abandoned.length === 0 && cleanup.kind === 'clean';

  return isClean ? 0 : 1;
}

type Env = CommandIO['env'];

// An empty value means unset, as in v1.
function readSetting(env: Env, name: string): string | undefined {
  const value = env[name];

  return value === '' ? undefined : value;
}

// The operator's way to enrol a device, as v1's `nixie enrol-code`: it works while other devices are
// signed in, so an owner who lost every device gets back in.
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

function readServeConfig(env: Env): NixieServeConfig | 'invalid-port' | undefined {
  const portSetting = readSetting(env, 'NIXIE_PORT');

  if (portSetting === undefined) {
    return undefined;
  }

  const port = Number(portSetting);

  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    return 'invalid-port';
  }

  const webDir = readSetting(env, 'NIXIE_WEB_DIR');

  return { port, ...(webDir === undefined ? {} : { webDir }) };
}

function readPromptConfig(env: Env): Pick<NixieConfig, 'definitionsDir' | 'ownerName'> {
  const definitionsDir = readSetting(env, 'NIXIE_DEFINITIONS_DIR');
  const ownerName = readSetting(env, 'NIXIE_OWNER_NAME');

  return {
    ...(definitionsDir === undefined ? {} : { definitionsDir }),
    ...(ownerName === undefined ? {} : { ownerName }),
  };
}

// Reads the owner's rules from NIXIE_RULES_DIR, printing each field it can't read. A rules file it
// refuses stops the start, so no call runs under rules the owner didn't write.
function readRules(io: CommandIO): readonly NixieRule[] | null {
  const folder = io.env['NIXIE_RULES_DIR'];

  if (folder === undefined || folder === '') {
    io.print(NO_RULES_WARNING);

    return [];
  }

  const parsed = readRuleFiles(folder);

  if (parsed.kind === 'refused') {
    for (const problem of parsed.problems) {
      io.print(`refused rules: ${problem.path}: ${problem.reason}`);
    }

    return null;
  }

  for (const warning of parsed.warnings) {
    io.print(`warning: rule ${warning.ruleID} in ${warning.path}: ${warning.message}`);
  }

  if (parsed.rules.length === 0) {
    io.print(
      `warning: ${folder} holds no rules, so every tool call of the assistant waits for your approval`,
    );
  }

  return parsed.rules;
}

type OpenedSocket =
  | { readonly kind: 'open'; readonly socket: HostSocket }
  | { readonly kind: 'failed'; readonly error: string };

function openHostSocket(started: NixieRunning, socketPath: string): OpenedSocket {
  try {
    return { kind: 'open', socket: serveHostSocket(started.hostClient(), socketPath) };
  } catch (error) {
    return { kind: 'failed', error: `${socketPath}: ${String(error)}` };
  }
}
