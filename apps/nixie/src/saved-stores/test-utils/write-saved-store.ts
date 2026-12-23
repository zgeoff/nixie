import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SAVED_FILES } from './constants.ts';
import type { WrittenStory } from './write-story.ts';

// Saves the story's store in a new folder, compressed, beside what its reads returned.
export async function writeSavedStore(
  folder: string,
  story: Pick<WrittenStory, 'dataPath' | 'saved'>,
): Promise<void> {
  const data = await readFile(story.dataPath);

  await mkdir(folder);
  await writeFile(join(folder, SAVED_FILES.store), Bun.gzipSync(data, { level: 9 }));
  await writeFile(join(folder, SAVED_FILES.reads), `${JSON.stringify(story.saved, null, 2)}\n`);
}
