import { installNixie } from './install-nixie.ts';
import type { NixieConfig } from './nixie-config.ts';
import { startNixie } from './start-nixie.ts';

export interface CommandIO {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly print: (line: string) => void;

  // Resolves when the operator asks the running host to stop, such as on SIGTERM.
  readonly stopRequested: Promise<void>;
}

const usage =
  'usage: nixie install | nixie start, with NIXIE_DATA_PATH and NIXIE_ROOT_KEY_PATH set';

// Returns the process exit code: 0 done, 1 refused, failed or stopped with cleanup pending, 2 a
// usage mistake.
export async function runNixieCommand(io: CommandIO): Promise<number> {
  const dataPath = io.env['NIXIE_DATA_PATH'];
  const rootKeyPath = io.env['NIXIE_ROOT_KEY_PATH'];
  const [command] = io.argv;

  if (
    dataPath === undefined ||
    rootKeyPath === undefined ||
    io.argv.length !== 1 ||
    (command !== 'install' && command !== 'start')
  ) {
    io.print(usage);

    return 2;
  }

  // An empty folder means unset, as in v1.
  const encoderSetting = io.env['NIXIE_ENCODER_DIR'];
  const encoderDir = encoderSetting === '' ? undefined : encoderSetting;

  const config: NixieConfig = {
    dataPath,
    rootKeyPath,
    ...(encoderDir === undefined ? {} : { encoderDir }),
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

  // A model's guest must run in a sandbox, and this build has none, so start refuses a model
  // setting instead of running a host that never answers.
  if (io.env['NIXIE_MODEL_API'] !== undefined) {
    io.print(
      "refused model: this build can't run a model, because it has no sandbox for the model's guest; unset NIXIE_MODEL_API to start nixie without a model",
    );

    return 1;
  }

  const started = await startNixie(config);

  if (started.kind === 'failed') {
    io.print(`start failed at ${started.step}: ${started.error}`);

    return 1;
  }

  io.print(`running ${started.installationID}`);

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
