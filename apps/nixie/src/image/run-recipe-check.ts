import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readErrorStatus } from '@heynixie/contract';
import { buildCheckClient } from './build-check-client.ts';
import { collectRecipeFailures } from './collect-recipe-failures.ts';
import { enrolCheckDevice } from './enrol-check-device.ts';
import { parseOperatorCode } from './parse-operator-code.ts';
import { readClientPage } from './read-client-page.ts';
import type { CheckConnection, ListedOperations, RunResult } from './types.ts';

const url = 'http://localhost:8080';
const connection: CheckConnection = { url, clientName: 'recipe-check', fetch };

// Drives the Compose recipe in the folder as a person who installs nixie would: installs it, signs a
// browser in with a code, makes a backup, then restarts it. Exits 1 with one line per expectation it
// missed.
async function runRecipeCheck(folder: string): Promise<number> {
  const compose = (args: readonly string[]): RunResult => {
    const ended = Bun.spawnSync(['docker', 'compose', ...args], { cwd: folder, stderr: 'pipe' });

    return {
      exitCode: ended.exitCode,
      output: ended.stdout.toString() + ended.stderr.toString(),
    };
  };

  // the root key, which the user's own account alone can read
  writeFileSync(
    join(folder, 'secrets', 'nixie-root-key'),
    crypto.getRandomValues(new Uint8Array(32)),
    { mode: 0o600 },
  );

  const install = compose(['run', '--rm', 'nixie', 'install']);
  const up = compose(['up', '--detach', '--wait']);

  // nothing answers after a start that failed, so say what Compose printed
  if (install.exitCode !== 0 || up.exitCode !== 0) {
    console.log(`::error::the recipe didn't start: ${install.output}${up.output}`);

    return 1;
  }

  const page = await fetch(url);
  const pageFailures = await readClientPage(url, page, fetch);

  const second = compose(['run', '--rm', 'nixie', 'start']);

  const token = await enrolCheckDevice(connection, {
    clientActionID: crypto.randomUUID(),
    code: parseOperatorCode(compose(['exec', '-T', 'nixie', 'nixie', 'enrol-code']).output),
    deviceName: 'Recipe check',
  });

  const operations = await readOperations(token);

  const backup = compose([
    'exec',
    '-T',
    'nixie',
    'nixie',
    'backup',
    '--to',
    '/data/backup/recipe-check',
  ]);

  const stopped = compose(['down']);
  const restarted = compose(['up', '--detach', '--wait']);

  const keptOperations = await readOperations(token);

  const failures = collectRecipeFailures({
    steps: { install, up, backup, stopped, restarted },
    served: { url, pageFailures, operations },
    second,
    keptOperations,
  });

  for (const failure of failures) {
    console.log(`::error::${failure}`);
  }

  if (failures.length === 0) {
    console.log(
      'the recipe installs nixie, signs a device in, makes a backup, and keeps the session over a restart',
    );
  }

  return failures.length === 0 ? 0 : 1;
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
