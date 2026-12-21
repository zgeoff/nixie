// nixie's process in the heavy test. `paint` paints a picture, `forget` also forgets it and waits for
// the clean-up, and `end` lets the clean-up's first round run, then prints the bytes left and how
// each file opens. Each holds at the named moment for the kill.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readStoredFiles } from '@heynixie/files/test-utils';
import { systemClock } from '@zgeoff/std';
import { z } from 'zod';
import { startFilesHost } from './start-files-host.ts';

const [folder = '', storageText = '', mode = '', holdAt = ''] = process.argv.slice(2);
const storage = z.enum(['store', 'folder']).parse(storageText);
const bytesPath = join(folder, 'bytes');

// Inside the heavy lane's limit, so a clean-up that never ends fails with what is left.
const settleLimitMs = 3000;

// Prints the moment and waits there for the kill.
function at(moment: string): Promise<void> {
  if (moment !== holdAt) {
    return Promise.resolve();
  }

  console.log(`at ${moment}`);

  return new Promise(() => {});
}

const started = await startFilesHost({
  dataPath: join(folder, 'nixie.db'),
  bytesPath,
  storage,
  at,
});

if (mode === 'paint' || mode === 'forget') {
  const painted = await started.paint();

  if (painted.kind !== 'done') {
    throw new Error(`painting ended ${JSON.stringify(painted)}`);
  }

  await at('kept');
}

// Returns once the clean-up has removed every file nixie no longer keeps.
async function readSettledFiles() {
  const startedAtMs = systemClock.now();

  let stored = await readStoredFiles(started.store);

  while (stored.files.some((file) => file.state !== 'saved')) {
    if (systemClock.now() - startedAtMs > settleLimitMs) {
      throw new Error(`the clean-up never ended: ${JSON.stringify(stored)}`);
    }

    await systemClock.sleep(20, new AbortController().signal);

    stored = await readStoredFiles(started.store);
  }

  return stored;
}

// The forget wakes the clean-up, which may be held at a moment of its removal for the kill.
if (mode === 'forget') {
  await started.forgetPainted();

  await readSettledFiles();
}

if (mode === 'end') {
  const stored = await readSettledFiles();

  const opened: string[] = [];

  for (const file of stored.files) {
    const read = await started.readBytes(file.fileID);

    opened.push(read.kind);
  }

  const inFolder = existsSync(bytesPath) ? readdirSync(bytesPath).length : 0;

  console.log(JSON.stringify({ left: storage === 'folder' ? inFolder : stored.contents, opened }));
}

await started.host.stop();
