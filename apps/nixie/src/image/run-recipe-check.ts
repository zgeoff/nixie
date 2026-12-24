import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readErrorStatus } from '@heynixie/contract';
import { parseLogLines } from '@heynixie/logger';
import { buildCheckClient } from './build-check-client.ts';
import { collectRecipeFailures } from './collect-recipe-failures.ts';
import { enrolCheckDevice } from './enrol-check-device.ts';
import { parseOperatorCode } from './parse-operator-code.ts';
import type { CheckConnection, ListedOperations, RunResult } from './types.ts';

const url = 'http://localhost:8080';
const connection: CheckConnection = { url, clientName: 'recipe-check', fetch };
const passwords = ['invented-data-password', 'invented-key-password'];

// Drives the Compose recipe in the folder as a person who installs nixie would: installs it, signs a
// browser in with a code, ships a backup to a folder, restarts it, then restores the backup. Exits 1
// with one line per expectation it missed.
async function runRecipeCheck(folder: string): Promise<number> {
  const compose = (args: readonly string[]): RunResult => {
    const ended = Bun.spawnSync(['docker', 'compose', ...args], { cwd: folder, stderr: 'pipe' });

    return {
      exitCode: ended.exitCode,
      output: ended.stdout.toString() + ended.stderr.toString(),
    };
  };

  writeDeployment(folder);

  const install = compose(['run', '--rm', 'nixie', 'install']);
  const up = compose(['up', '--detach', '--wait']);

  // nothing answers after a start that failed, so say what Compose printed
  if (install.exitCode !== 0 || up.exitCode !== 0) {
    console.log(`::error::the recipe didn't start: ${install.output}${up.output}`);

    return 1;
  }

  const page = await fetch(url).then((response) => response.text());

  const second = compose(['run', '--rm', 'nixie', 'start']);

  const token = await enrolCheckDevice(connection, {
    clientActionID: crypto.randomUUID(),
    code: parseOperatorCode(compose(['exec', '-T', 'nixie', 'nixie', 'enrol-code']).output),
    deviceName: 'Recipe check',
  });

  const operations = await readOperations(token);
  const shipped = await waitForBackup(() => compose(['logs', '--no-log-prefix', 'nixie']).output);

  const nixieEnv = compose(['exec', '-T', 'nixie', 'env']).output;

  compose(['down']);

  const restarted = compose(['up', '--detach', '--wait']);

  const keptOperations = await readOperations(token);

  const fetched = compose(['run', '--rm', 'backup', 'fetch', '--to', '/restore/newest']);

  compose(['stop']);

  const restore = ['restore', '--from', '/restore/newest', '--yes'];
  const restored = compose(['run', '--rm', 'nixie', ...restore]);
  const resumed = compose(['up', '--detach', '--wait']);

  const endedSession = await readOperations(token);

  // the fetched copy holds its keys beside its data, so the guide has you delete it
  const removal = ['--no-deps', '--entrypoint', 'rm', 'nixie', '-r', '/restore/newest'];
  const removed = compose(['run', '--rm', ...removal]);
  const left = compose(['exec', '-T', 'nixie', 'ls', '-A', '/restore']);

  const failures = collectRecipeFailures({
    steps: { install, up, restarted, fetched, restored, resumed, removed, left },
    served: { url, page, operations },
    second,
    hasShipped: shipped,
    heldPasswords: passwords.filter((password) => nixieEnv.includes(password)),
    keptOperations,
    endedSession,
    fetchedCopies: left.output.trim(),
  });

  for (const failure of failures) {
    console.log(`::error::${failure}`);
  }

  if (failures.length === 0) {
    console.log(
      'the recipe installs nixie, signs a device in, ships a backup, keeps the session over a restart, restores the backup with every session ended, and deletes the fetched copy',
    );
  }

  return failures.length === 0 ? 0 : 1;
}

// What a person writes before the first start: the root key, which their own user alone can read, and
// where the backups go. A folder of the host stands for the storage.
function writeDeployment(folder: string): void {
  const storage = join(folder, 'storage');

  mkdirSync(storage);

  // nixie's user in the container, who is nobody here, makes the repositories
  chmodSync(storage, 0o777);

  writeFileSync(
    join(folder, 'secrets', 'nixie-root-key'),
    crypto.getRandomValues(new Uint8Array(32)),
    { mode: 0o600 },
  );

  writeFileSync(
    join(folder, 'backup.env'),
    [
      'NIXIE_BACKUP_DATA_REPOSITORY=/storage/data',
      `NIXIE_BACKUP_DATA_PASSWORD=${String(passwords[0])}`,
      'NIXIE_BACKUP_KEY_REPOSITORY=/storage/keys',
      `NIXIE_BACKUP_KEY_PASSWORD=${String(passwords[1])}`,
      'NIXIE_BACKUP_POLL_SECONDS=2',
      '',
    ].join('\n'),
  );

  writeFileSync(
    join(folder, 'compose.override.yaml'),
    "services:\n  backup:\n    volumes: ['./storage:/storage']\n",
  );
}

// The operations a session lists, or the status of the refusal.
async function readOperations(token: string): Promise<ListedOperations> {
  try {
    const listed = await buildCheckClient(connection, token).operations.list({});

    return listed.operations.map((listing) => listing.operation);
  } catch (error) {
    return readErrorStatus(error) ?? null;
  }
}

// Whether nixie heard within two minutes that a backup reached the storage. It looks for the job's
// receipt once a minute.
async function waitForBackup(readLog: () => string): Promise<boolean> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const hasShipped = parseLogLines(readLog()).some(
      (line) => line.event === 'backups.received' && line['outcome'] === 'published',
    );

    if (hasShipped) {
      return true;
    }

    await Bun.sleep(2000);
  }

  return false;
}

if (import.meta.main) {
  const folder = process.env['RECIPE_DIR'];

  if (folder === undefined || folder === '') {
    console.error(
      'usage: RECIPE_DIR=<a copy of deploy/compose with real images> bun run-recipe-check.ts',
    );

    process.exit(2);
  }

  const exitCode = await runRecipeCheck(folder);

  process.exit(exitCode);
}
