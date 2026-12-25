import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import invariant from 'tiny-invariant';
import { createBackupJob } from './create-backup-job.ts';
import type { Shop } from './start-shop.ts';

export interface LocalNixieOptions {
  // the harness's own folder, which its stop removes
  readonly folder: string;

  // runs the model's code in Docker containers; without it, nixie has no code tools
  readonly hasCode: boolean;

  // the image that a local build of the computer made, and the site that it opens; null leaves nixie
  // without a computer
  readonly computer: {
    readonly image: string;
    readonly site: Pick<Shop, 'port' | 'securePort'>;
  } | null;

  // copies the store on a schedule, and gives the checks a job that ships the copies; without it, each
  // check that moves the clock an hour would meet a late backup
  readonly hasBackups: boolean;
}

const root = join(import.meta.dir, '..', '..', '..', '..');
const nixieFolder = join(root, 'apps', 'nixie');
const cliPath = join(nixieFolder, 'dist', 'fault-build', 'run-fault-nixie.js');

// Builds the test build that the end-to-end tests run and the web client from the worktree, so a
// check meets the program a person runs. Returns the program and its settings.
export async function writeLocalNixie(options: LocalNixieOptions) {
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

  const env = readNixieEnv(options, webDir);
  const dataFolder = dirname(env.NIXIE_DATA_PATH);

  // beside the store, so a reset empties both folders too
  const backupDir = join(dataFolder, 'backups');

  const backupJob = createBackupJob({
    programPath: join(root, 'apps', 'backup-job', 'src', 'main.ts'),
    backupDir,
    storageDir: join(dataFolder, 'storage'),
  });

  return options.hasBackups
    ? { cliPath, env: { ...env, NIXIE_BACKUP_DIR: backupDir }, backupJob }
    : { cliPath, env, backupJob: null };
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

// Nothing of the caller's environment passes but PATH, so a variable of a real nixie never reaches
// this one.
function readNixieEnv(options: LocalNixieOptions, webDir: string) {
  const folder = options.folder;
  const dataFolder = join(folder, 'data');

  return {
    HOME: folder,

    // a killed nixie leaves its guests' folders, so they go where the harness's stop removes them
    TMPDIR: folder,
    PATH: process.env['PATH'] ?? '',
    NIXIE_DATA_PATH: join(dataFolder, 'nixie.db'),
    NIXIE_ROOT_KEY_PATH: join(dataFolder, 'root.key'),

    // off offers the switch on the page, and leaves it to the check to turn copies on
    NIXIE_REQUEST_COPIES: 'off',
    NIXIE_REQUEST_COPIES_DIR: join(dataFolder, 'request-copies'),
    NIXIE_WEB_DIR: webDir,
    NIXIE_MODEL_API: 'anthropic-messages',

    // nixie refuses a model that its provider catalog does not list
    NIXIE_MODEL: 'claude-haiku-5-5',
    NIXIE_MODEL_EFFORT: 'medium',
    NIXIE_MODEL_KEY_PATH: join(dataFolder, 'model.key'),
    NIXIE_MODEL_CONTEXT_WINDOW: '200000',
    NIXIE_MODEL_SEES_PICTURES: 'yes',

    // the test build runs its guests as processes, so nothing reaches an impd
    NIXIE_IMPD_URL: 'http://127.0.0.1:9',
    NIXIE_IMPD_TOKEN_PATH: join(dataFolder, 'impd.token'),
    NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    ...(options.hasCode ? { NIXIE_CODE_IMAGE: TEST_IMAGE } : {}),
    ...(options.computer === null
      ? {}
      : {
          // nixie takes an image by its digest, and a local build has none
          NIXIE_COMPUTER_IMAGE: `computer@sha256:${'b'.repeat(64)}`,
          NIXIE_TEST_COMPUTER_IMAGE: options.computer.image,
          NIXIE_TEST_SITE_PORT: String(options.computer.site.port),
          NIXIE_TEST_SITE_SECURE_PORT: String(options.computer.site.securePort),
        }),
  };
}
