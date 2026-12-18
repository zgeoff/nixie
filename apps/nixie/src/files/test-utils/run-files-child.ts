// The heavy test runs this as nixie's process. It paints a picture, or forgets one, stops at a named
// moment for a kill, and once run to the end prints which bytes are left and which pictures open.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { FileStorage } from '@heynixie/files';
import { systemClock } from '@zgeoff/std';
import { z } from 'zod';
import { createFolderStorage } from './create-folder-storage.ts';
import { startStudio } from './start-studio.ts';

const [folder = '', holdAt = ''] = process.argv.slice(2);
const bytesFolder = join(folder, 'bytes');

// Prints the moment and waits there for the kill.
function at(moment: string): Promise<void> {
  if (moment !== holdAt) {
    return Promise.resolve();
  }

  console.log(`at ${moment}`);

  return new Promise(() => {});
}

const inFolder = createFolderStorage(bytesFolder);

const storage: FileStorage = {
  read: inFolder.read,
  write: async (id, sealed) => {
    await at('before-put');

    await inFolder.write(id, sealed);

    await at('after-put');
  },
  remove: async (id) => {
    await at('before-remove');

    await inFolder.remove(id);

    await at('after-remove');
  },
};

const studio = await startStudio({
  path: join(folder, 'nixie.db'),
  clock: systemClock,
  storage,
  at,
});

const painted = z.object({ value: z.object({ picture: z.string() }) });

if (holdAt !== '') {
  const result = await studio.inThread('home', 'shed.paint', { subject: 'beans' });

  const fileID = painted.parse(result).value.picture;

  await at('kept');

  const sitting = await studio.readSittingOf(fileID);

  await studio.host.writePorts((wired) => studio.shed.forget(wired, sitting));

  // The clean-up reaches its moment, and the kill comes there.
  await new Promise(() => {});
}

// Ends once the clean-up has nothing left to do.

async function readCounts() {
  const files = await studio.readFileIDs();

  return { files, left: existsSync(bytesFolder) ? readdirSync(bytesFolder) : [] };
}

let state = await readCounts();

while (state.files.some((file) => file.state !== 'kept')) {
  await systemClock.sleep(20, new AbortController().signal);

  state = await readCounts();
}

const opened: string[] = [];

for (const file of state.files) {
  const read = await studio.files.ofThread.readBytes('home', file.id);

  opened.push(read.kind);
}

await studio.host.stop();

console.log(JSON.stringify({ left: state.left.length, opened }));
