import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SAVED_FILES } from './constants.ts';
import type { WrittenStory } from './write-story.ts';

// Saves the story's store in a new folder, compressed, beside what its reads returned. The folder
// appears only once both files are whole, so a save that failed can run again.
export async function writeSavedStore(
  folder: string,
  story: Pick<WrittenStory, 'dataPath' | 'saved'>,
): Promise<void> {
  const partial = `${folder}.partial`;

  const data = await readFile(story.dataPath);

  await rm(partial, { recursive: true, force: true });
  await mkdir(partial);
  await writeFile(join(partial, SAVED_FILES.store), Bun.gzipSync(data, { level: 9 }));
  await writeFile(join(partial, SAVED_FILES.reads), `${JSON.stringify(story.saved, null, 2)}\n`);
  await rename(partial, folder);
}
