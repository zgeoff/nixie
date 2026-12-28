import { onTestFinished } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { createNixieRunner } from '../create-nixie-runner.ts';

export async function createTestProgram() {
  const folder = createTempDir('nixie-runner').path;
  const cliPath = join(folder, 'program.js');
  const dataPath = join(folder, 'data', 'nixie.db');
  const lines: string[] = [];

  // A stand-in for nixie's program: it writes its store at the install, and says at the start how
  // far its clock was moved before.
  const program = `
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

    // the runner that each start of the program makes
    createRunner: async () => {
      const runner = await createNixieRunner({
        cliPath,
        env: {
          PATH: process.env['PATH'],
          NIXIE_DATA_PATH: dataPath,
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
