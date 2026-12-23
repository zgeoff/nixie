import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SAVED_FILES } from './constants.ts';
import type { WrittenStory } from './write-story.ts';

// Saves each story's store in a new folder, compressed, beside what its reads returned, under the
// name of its feature. The new folder appears only once every file is whole, so a save that failed
// can run again.
export async function writeSavedStore(
  folder: string,
  stories: readonly Pick<WrittenStory, 'feature' | 'dataPath' | 'saved'>[],
): Promise<void> {
  const partial = `${folder}.partial`;

  await rm(partial, { recursive: true, force: true });
  await mkdir(partial);

  for (const story of stories) {
    const data = await readFile(story.dataPath);

    const own = join(partial, story.feature);

    await mkdir(own);
    await writeFile(join(own, SAVED_FILES.store), Bun.gzipSync(data, { level: 9 }));
    await writeFile(join(own, SAVED_FILES.reads), `${JSON.stringify(story.saved, null, 2)}\n`);
  }

  await rename(partial, folder);
}
