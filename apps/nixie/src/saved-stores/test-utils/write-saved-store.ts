import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { constants, zstdCompressSync } from 'node:zlib';
import { readInstalledStore } from '../../test-utils/read-installed-store.ts';
import { SAVED_FILES, STORY_ROOT_KEY, STORY_START_MS } from './constants.ts';
import type { WrittenStory } from './write-story.ts';

// The window reaches over a whole store and the install before it.
const PACKING = {
  [constants.ZSTD_c_compressionLevel]: 9,
  [constants.ZSTD_c_windowLog]: 23,
};

// Saves each story's store in a new folder, beside what its reads returned, under the name of its
// part. Every part starts on a copy of one install, so the folder keeps the install once, and each
// store is packed against it.
export async function writeSavedStore(
  folder: string,
  stories: readonly Pick<WrittenStory, 'name' | 'dataPath' | 'saved'>[],
): Promise<void> {
  const install = await readInstalledStore(STORY_START_MS, STORY_ROOT_KEY);

  await mkdir(folder);

  await writeFile(
    join(folder, SAVED_FILES.install),
    zstdCompressSync(install.data, { params: PACKING }),
  );

  for (const story of stories) {
    const own = join(folder, story.name);

    const data = await readFile(story.dataPath);

    await mkdir(own);

    await writeFile(
      join(own, SAVED_FILES.store),
      zstdCompressSync(data, { params: PACKING, dictionary: install.data }),
    );

    await writeFile(join(own, SAVED_FILES.reads), `${JSON.stringify(story.saved, null, 2)}\n`);
  }
}
