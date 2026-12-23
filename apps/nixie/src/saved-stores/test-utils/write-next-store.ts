import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readOptionalText } from '@zgeoff/std';
import { collectDataKeys } from './collect-data-keys.ts';
import { SAVED_FILES } from './constants.ts';
import { pickSaveStep } from './pick-save-step.ts';
import type { SaveStep } from './pick-save-step.ts';
import type { StoryPart } from './types.ts';
import { writeSavedStore } from './write-saved-store.ts';
import { writeStory } from './write-story.ts';
import type { WrittenStory } from './write-story.ts';

interface NextStoreRequest {
  // Where shapes.txt and the saved stores live.
  readonly folder: string;
  readonly parts: readonly StoryPart[];

  // Saves the first stores, which the user asks for.
  readonly isFirst: boolean;
}

// Runs each part of the story on a store of its own, records each shape they wrote in shapes.txt,
// and saves the stores that the step names. Returns what it did.
export async function writeNextStore(request: NextStoreRequest): Promise<SaveStep> {
  const scratch = await mkdtemp(join(tmpdir(), 'nixie-story-'));

  try {
    const dataKeys = collectDataKeys(request.parts);
    const stories: WrittenStory[] = [];

    for (const part of request.parts) {
      const story = await writeStory(join(scratch, String(stories.length)), part, dataKeys);

      stories.push(story);
    }

    const shapesPath = join(request.folder, SAVED_FILES.shapes);

    await mkdir(request.folder, { recursive: true });

    const recorded = await readOptionalText(shapesPath);
    const names = await readdir(request.folder);

    const step = pickSaveStep({
      written: stories,
      recorded: recorded?.split('\n').filter((line) => line !== '') ?? [],
      stores: names.filter((name) => /^\d{4}$/u.test(name)),
      isFirst: request.isFirst,
    });

    // The stores come first, so a save that fails leaves its shapes unrecorded and can run again.
    if (step.kind === 'save') {
      await writeSavedStore(
        join(request.folder, step.store),
        stories.filter((story) => step.parts.includes(story.name)),
      );
    }

    if (step.kind !== 'nothing') {
      await writeFile(shapesPath, `${step.lines.join('\n')}\n`);
    }

    return step;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
