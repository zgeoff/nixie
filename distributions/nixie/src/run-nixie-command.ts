import { isTimeZone } from '@heynixie/tasks';
import { checkNixieEncoder } from './encoder/check-nixie-encoder.ts';
import { installNixie } from './install-nixie.ts';
import type { NixieConfig, NixieServeConfig } from './nixie-config.ts';
import { readRuleFiles } from './rules/read-rule-files.ts';
import type { NixieRule } from './rules/types.ts';
import { startNixie } from './start-nixie.ts';

export interface CommandIO {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly print: (line: string) => void;

  // Resolves when the operator asks the running host to stop, such as on SIGTERM.
  readonly stopRequested: Promise<void>;
}

const usage =
  'usage: nixie install | nixie start, with NIXIE_DATA_PATH and NIXIE_ROOT_KEY_PATH set; to serve the API and web client on loopback, set NIXIE_OWNER_TOKEN_PATH (in a container, reach it on the host network), and NIXIE_PORT (default 8080) and NIXIE_WEB_DIR as needed; NIXIE_OWNER_ZONE (default UTC) sets the zone of task schedules, and NIXIE_DEFINITIONS_DIR and NIXIE_OWNER_NAME shape the prompt the model gets; nixie check-encoder, with NIXIE_ENCODER_DIR set';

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
    (command !== 'install' && command !== 'start')
  ) {
    io.print(usage);

    return 2;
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

  const config: NixieConfig = {
    dataPath,
    rootKeyPath,
    ...(encoderDir === undefined ? {} : { encoderDir }),
    ...(serve === undefined ? {} : { serve }),
    ...(ownerZone === undefined ? {} : { ownerZone }),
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

  // A model may run only once the owner sees and can undo each memory it writes (decision 0008), so
  // start refuses a model setting until memory notices land.
  if (io.env['NIXIE_MODEL_API'] !== undefined) {
    io.print(
      'refused model: nixie runs no model until the owner can see and undo what it remembers; unset NIXIE_MODEL_API to start nixie without a model',
    );

    return 1;
  }

  const rules = readRules(io);

  if (rules === null) {
    return 1;
  }

  const started = await startNixie({ ...config, rules });

  if (started.kind === 'failed') {
    io.print(`start failed at ${started.step}: ${started.error}`);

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

  const shutdown = await started.stop();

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

const DEFAULT_PORT = 8080;

function readServeConfig(env: Env): NixieServeConfig | 'invalid-port' | undefined {
  const ownerTokenPath = readSetting(env, 'NIXIE_OWNER_TOKEN_PATH');

  if (ownerTokenPath === undefined) {
    return undefined;
  }

  const portSetting = readSetting(env, 'NIXIE_PORT');
  const port = portSetting === undefined ? DEFAULT_PORT : Number(portSetting);

  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    return 'invalid-port';
  }

  const webDir = readSetting(env, 'NIXIE_WEB_DIR');

  return { ownerTokenPath, port, ...(webDir === undefined ? {} : { webDir }) };
}

// Reads the owner's rules from NIXIE_RULES_DIR, printing each field it can't read. A rules file it
// refuses stops the start, so no call runs under rules the owner didn't write.
function readRules(io: CommandIO): readonly NixieRule[] | null {
  const folder = io.env['NIXIE_RULES_DIR'];

  if (folder === undefined || folder === '') {
    io.print(
      'warning: no rules are in force, so every tool call of the assistant waits for your approval; set NIXIE_RULES_DIR to a folder of rules files',
    );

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

function readPromptConfig(env: Env): Pick<NixieConfig, 'definitionsDir' | 'ownerName'> {
  const definitionsDir = readSetting(env, 'NIXIE_DEFINITIONS_DIR');
  const ownerName = readSetting(env, 'NIXIE_OWNER_NAME');

  return {
    ...(definitionsDir === undefined ? {} : { definitionsDir }),
    ...(ownerName === undefined ? {} : { ownerName }),
  };
}
