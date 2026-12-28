import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import invariant from 'tiny-invariant';
import { buildNixieEnv } from './build-nixie-env.ts';
import type { NixieEnvOptions } from './build-nixie-env.ts';
import { DRAWING_IMAGE } from './constants.ts';
import { createBackupJob } from './create-backup-job.ts';
import type { StartSwitches } from './pick-start-switches.ts';

export interface LocalNixieOptions extends StartSwitches, Pick<NixieEnvOptions, 'computer'> {
  // the harness's own folder, which its stop removes
  readonly folder: string;
}

const bun = process.execPath;
const root = join(import.meta.dir, '..', '..', '..', '..');
const nixieFolder = join(root, 'apps', 'nixie');
const cliPath = join(nixieFolder, 'dist', 'fault-build', 'run-fault-nixie.js');

// Builds the test build that the end-to-end tests run and the web client from the worktree, so a
// check meets the program a person runs. Returns the program and its settings.
export async function writeLocalNixie(options: LocalNixieOptions) {
  const webDir = join(options.folder, 'web');

  await mkdir(webDir, { recursive: true });

  await Promise.all([
    runStep([bun, 'src/test-utils/recover/write-fault-build.ts'], nixieFolder),
    writeWebClient(webDir, options.hasDrawing),
    ...(options.hasCode ? [runStep([bun, 'run', 'ci:test-docker:pull-image'], root)] : []),
    ...(options.hasDrawing
      ? [
          // quiet, it prints the image's ID, and what went wrong when the build fails
          runStep(
            [
              'docker',
              'build',
              '--quiet',
              '-f',
              'guests/draw/Dockerfile',
              '-t',
              DRAWING_IMAGE,
              '.',
            ],
            root,
          ),
        ]
      : []),
  ]);

  const env = buildNixieEnv({ ...options, webDir, path: process.env['PATH'] ?? '' });
  const dataFolder = dirname(env.NIXIE_DATA_PATH);

  // beside the store, so a reset empties both folders too
  const backupDir = join(dataFolder, 'backups');

  const backupJob = createBackupJob({
    programPath: join(root, 'apps', 'backup-job', 'src', 'main.ts'),
    backupDir,
    filesDir: env.NIXIE_FILES_DIR,
    storageDir: join(dataFolder, 'storage'),
  });

  return options.hasBackups
    ? { cliPath, env: { ...env, NIXIE_BACKUP_DIR: backupDir }, backupJob }
    : { cliPath, env, backupJob: null };
}

async function runStep(
  argv: readonly string[],
  cwd: string,
  variables: Readonly<Record<string, string>> = {},
): Promise<void> {
  const step = Bun.spawn([...argv], {
    cwd,
    env: { ...process.env, ...variables },
    stdout: 'ignore',
    stderr: 'inherit',
  });

  const exitCode = await step.exited;

  invariant(exitCode === 0, `${argv.join(' ')} exited ${String(exitCode)}`);
}

// The page that draws previews goes in a folder of the web client's own, which the client's build
// empties first. Vite also allows one build of a project at a time.
async function writeWebClient(webDir: string, hasDrawing: boolean): Promise<void> {
  const webFolder = join(root, 'apps', 'web');
  const build = [bun, 'x', 'vite', 'build', '--logLevel', 'error'];

  await runStep([...build, '--outDir', webDir, '--emptyOutDir'], webFolder, {
    WEB_ENTRY: join(nixieFolder, 'web', 'main.ts'),
  });

  if (hasDrawing) {
    const drawingDir = join(webDir, 'drawing');

    await runStep(
      [...build, '--config', 'vite.drawing.config.ts', '--outDir', drawingDir],
      webFolder,
    );
  }
}
