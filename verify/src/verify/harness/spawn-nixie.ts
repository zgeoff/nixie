import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import invariant from 'tiny-invariant';
import { parseEnrolmentCode } from '../parse-enrolment-code.ts';
import { advanceNixieClock } from './advance-nixie-clock.ts';
import { waitForServing } from './wait-for-serving.ts';

export interface SpawnedNixie {
  readonly cliPath: string;
  readonly dataPath: string;

  // the settings nixie runs with, and the only environment it has
  readonly env: Readonly<Record<string, string>>;

  // Starts nixie on its store and returns its URL once it serves. Each later start keeps the port,
  // so an open page reaches it.
  readonly start: () => Promise<string>;

  readonly waitForExit: () => Promise<unknown>;
  readonly issueCode: () => Promise<string>;

  // how far nixie's clock runs ahead of the real one
  readonly readSkippedMs: () => number;
  readonly advanceClock: (skipMs: number) => void;

  // Stops the sandbox host from answering nixie, or lets it answer again. It holds across a restart.
  readonly updateSandboxHost: (state: 'on' | 'off') => Promise<void>;
  readonly stop: () => Promise<void>;
}

export interface SpawnNixieOptions {
  // the harness's own folder, which its stop removes
  readonly folder: string;
  readonly modelURL: string;

  // runs the model's code in Docker containers; without it, nixie has no code tools
  readonly hasCode: boolean;
}

const root = join(import.meta.dir, '..', '..', '..', '..');
const nixieFolder = join(root, 'apps', 'nixie');
const cliPath = join(nixieFolder, 'dist', 'fault-build', 'run-fault-nixie.js');

interface RunningNixie {
  child: Bun.Subprocess | null;
  port: number;
  skippedMs: number;
}

// Builds the test build that the end-to-end tests run and the web client, installs an empty store,
// and runs nixie from them as child processes, so a check meets the program a person runs.
export async function spawnNixie(options: SpawnNixieOptions): Promise<SpawnedNixie> {
  const webDir = join(options.folder, 'web');

  await mkdir(webDir, { recursive: true });

  await Promise.all([
    runStep(['src/test-utils/recover/write-fault-build.ts'], nixieFolder),
    runStep(
      ['x', 'vite', 'build', '--outDir', webDir, '--emptyOutDir', '--logLevel', 'error'],
      join(root, 'apps', 'web'),
      { WEB_ENTRY: join(nixieFolder, 'web', 'main.ts') },
    ),
    ...(options.hasCode ? [runStep(['run', 'ci:test-docker:pull-image'], root)] : []),
  ]);

  const env = await writeNixieEnv(options, webDir);

  const sandboxHostOffPath = join(options.folder, 'sandbox-host-off');
  const running: RunningNixie = { child: null, port: 0, skippedMs: 0 };

  const spawn = (command: string, port: number) =>
    Bun.spawn([process.execPath, cliPath, command], {
      cwd: options.folder,
      env: {
        ...env,
        NIXIE_PORT: String(port),
        NIXIE_TEST_SKIPPED_MS: String(running.skippedMs),
        NIXIE_TEST_SANDBOX_HOST_OFF_PATH: sandboxHostOffPath,
      },

      // the channel that moves nixie's clock
      ipc: () => {},
      stdout: 'pipe',
      stderr: 'inherit',
    });

  const runCommand = async (command: string): Promise<string> => {
    const child = spawn(command, 0);

    const [printed, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      child.exited,
    ]);

    invariant(exitCode === 0, `nixie ${command} exited ${String(exitCode)}`);

    return printed;
  };

  await runCommand('install');

  return {
    cliPath,
    dataPath: env.NIXIE_DATA_PATH,
    env,
    start: async () => {
      const child = spawn('start', running.port);

      running.child = child;

      const url = await waitForServing(child);

      running.port = Number(new URL(url).port);

      return url;
    },
    waitForExit: () => running.child?.exited ?? Promise.resolve(),
    issueCode: async () => {
      const printed = await runCommand('enrol-code');

      const code = parseEnrolmentCode(printed);

      invariant(code !== null, 'nixie enrol-code printed no code');

      return code;
    },
    readSkippedMs: () => running.skippedMs,
    advanceClock: (skipMs) => {
      advanceNixieClock(running, skipMs);
    },
    updateSandboxHost: (state) =>
      state === 'off' ? writeFile(sandboxHostOffPath, '') : rm(sandboxHostOffPath, { force: true }),
    stop: async () => {
      running.child?.kill('SIGTERM');

      await running.child?.exited;
    },
  };
}

async function runStep(
  args: readonly string[],
  cwd: string,
  variables: Readonly<Record<string, string>> = {},
): Promise<void> {
  const step = Bun.spawn([process.execPath, ...args], {
    cwd,
    env: { ...process.env, ...variables },
    stdout: 'ignore',
    stderr: 'inherit',
  });

  const exitCode = await step.exited;

  invariant(exitCode === 0, `bun ${args.join(' ')} exited ${String(exitCode)}`);
}

// Writes the key files nixie reads, and returns its settings. Nothing of the caller's environment
// passes but PATH, so a variable of a real nixie never reaches this one.
async function writeNixieEnv(options: SpawnNixieOptions, webDir: string) {
  const folder = options.folder;
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const rootKeyPath = join(folder, 'root.key');
  const modelKeyPath = join(folder, 'model.key');
  const impdTokenPath = join(folder, 'impd.token');

  await Promise.all([
    writeFile(rootKeyPath, rootKey),
    writeFile(modelKeyPath, 'scripted-model-key'),
    writeFile(impdTokenPath, 'unused'),
  ]);

  return {
    HOME: folder,

    // a killed nixie leaves its guests' folders, so they go where the harness's stop removes them
    TMPDIR: folder,
    PATH: process.env['PATH'] ?? '',
    NIXIE_DATA_PATH: join(folder, 'nixie.db'),
    NIXIE_ROOT_KEY_PATH: rootKeyPath,
    NIXIE_REQUEST_COPIES_DIR: join(folder, 'request-copies'),
    NIXIE_WEB_DIR: webDir,
    NIXIE_MODEL_API: 'anthropic-messages',

    // nixie refuses a model that its provider catalog does not list
    NIXIE_MODEL: 'claude-haiku-5-5',
    NIXIE_MODEL_BASE_URL: options.modelURL,
    NIXIE_LOCAL_ORIGINS: new URL(options.modelURL).origin,
    NIXIE_MODEL_EFFORT: 'medium',
    NIXIE_MODEL_KEY_PATH: modelKeyPath,
    NIXIE_MODEL_CONTEXT_WINDOW: '200000',
    NIXIE_MODEL_SEES_PICTURES: 'yes',

    // the test build runs its guests as processes, so nothing reaches an impd
    NIXIE_IMPD_URL: 'http://127.0.0.1:9',
    NIXIE_IMPD_TOKEN_PATH: impdTokenPath,
    NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    ...(options.hasCode ? { NIXIE_CODE_IMAGE: TEST_IMAGE } : {}),
  };
}
