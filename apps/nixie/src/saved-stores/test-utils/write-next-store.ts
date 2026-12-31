import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectDataKeys } from './collect-data-keys.ts';
import { SAVED_FILES } from './constants.ts';
import type { StoryPart } from './types.ts';
import { writeSavedStore } from './write-saved-store.ts';
import { writeStory } from './write-story.ts';
import type { WrittenStory } from './write-story.ts';

interface NextStoreRequest {
  // Where shapes.txt and the saved stores live.
  readonly folder: string;
  readonly parts: readonly StoryPart[];

  // The names of the parts whose stores to save.
  readonly saved: readonly string[];
}

// Runs each part of the story on a store of its own and writes each shape they wrote to shapes.txt.
// Then saves the stores of the parts that the request names, beside those saved before. Returns the
// name of the new folder, or null when the request names no part.
export async function writeNextStore(request: NextStoreRequest): Promise<string | null> {
  const scratch = await mkdtemp(join(tmpdir(), 'nixie-story-'));

  try {
    const dataKeys = collectDataKeys(request.parts);
    const stories: WrittenStory[] = [];

    for (const part of request.parts) {
      const story = await writeStory(join(scratch, String(stories.length)), part, dataKeys);

      stories.push(story);
    }

    const lines = new Set(stories.flatMap((story) => story.lines));

    await writeFile(
      join(request.folder, SAVED_FILES.shapes),
      `${[...lines].toSorted().join('\n')}\n`,
    );

    if (request.saved.length === 0) {
      return null;
    }

    const names = await readdir(request.folder);

    const numbers = names.filter((name) => /^\d{4}$/u.test(name)).map(Number);
    const next = String(Math.max(0, ...numbers) + 1).padStart(4, '0');

    await writeSavedStore(
      join(request.folder, next),
      stories.filter((story) => request.saved.includes(story.name)),
    );

    return next;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
