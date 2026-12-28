import { onTestFinished } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { createNixieRunner } from '../create-nixie-runner.ts';

export async function createTestProgram() {
  const folder = createTempDir('nixie-runner').path;
  const cliPath = join(folder, 'program.js');
  const dataPath = join(folder, 'data', 'nixie.db');
  const filesPath = join(folder, 'data', 'files');
  const lines: string[] = [];

  // A stand-in for nixie's program. Its restore adds only the files that the files folder lacks, as
  // nixie's does. An entry in the backup named lost-store makes it remove the store set aside, and
  // one named full-disk makes it fail at the end.
  const program = `
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const path = process.env.NIXIE_DATA_PATH;
const command = process.argv[2];

if (command === 'install') {
  await Bun.write(path, 'empty');
}

if (command === 'restore') {
  if (await Bun.file(path).exists()) {
    console.log('refused store-unreadable: move the store aside first');
    process.exit(1);
  }

  await Bun.write(path, 'a backup');

  const backup = process.argv[process.argv.indexOf('--from') + 1];
  const files = join(backup, 'files');

  if (existsSync(files)) {
    cpSync(files, process.env.NIXIE_FILES_DIR, { recursive: true, force: false });
  }

  if (existsSync(join(backup, 'lost-store'))) {
    for (const name of readdirSync(dirname(path))) {
      if (name.startsWith(basename(path) + '.aside')) {
        rmSync(join(dirname(path), name), { recursive: true });
      }
    }
  }

  if (existsSync(join(backup, 'full-disk'))) {
    console.log('refused restore-failed: the disk is full');
    process.exit(1);
  }
}

if (command === 'enrol-code') {
  console.log('enrolment code FERN-42, works once');
}

if (command === 'start') {
  process.on('message', () => {});
  console.log('skipped ' + process.env.NIXIE_TEST_SKIPPED_MS);
  console.log('stand-ins ' + process.env.NIXIE_TEST_STAND_INS);
  console.log(JSON.stringify({ event: 'nixie.serving', url: 'http://localhost:43210' }));
  setInterval(() => {}, 1000);
}

if (command !== 'start') {
  process.exit(0);
}
`;

  await writeFile(cliPath, program);

  return {
    lines,
    dataPath,
    filesPath,

    // a folder for the test to write a backup in
    backupPath: join(folder, 'fetched'),

    // the runner that each start of the program makes
    createRunner: async (filesDir = filesPath) => {
      const runner = await createNixieRunner({
        cliPath,
        env: {
          PATH: process.env['PATH'],
          NIXIE_DATA_PATH: dataPath,
          NIXIE_FILES_DIR: filesDir,
          NIXIE_ROOT_KEY_PATH: join(folder, 'data', 'root.key'),
          NIXIE_MODEL_KEY_PATH: join(folder, 'data', 'model.key'),
          NIXIE_IMPD_TOKEN_PATH: join(folder, 'data', 'impd.token'),
        },
        standIns: { 'https://api.orchard.test': 'http://127.0.0.1:9' },
        port: 0,
        model: 'real',
        onLine: (line) => {
          lines.push(line);
        },
      });

      onTestFinished(runner.stop);

      return runner;
    },
  };
}
