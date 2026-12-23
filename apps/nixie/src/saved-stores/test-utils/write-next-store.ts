import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readOptionalText } from '@zgeoff/std';
import { SAVED_FILES } from './constants.ts';
import { pickSaveStep } from './pick-save-step.ts';
import type { SaveStep } from './pick-save-step.ts';
import type { StoryPart } from './types.ts';
import { writeSavedStore } from './write-saved-store.ts';
import { writeStory } from './write-story.ts';

interface NextStoreRequest {
  // Where shapes.txt and the saved stores live.
  readonly folder: string;
  readonly parts: readonly StoryPart[];

  // Saves the first store, which the owner asks for.
  readonly isFirst: boolean;
}

// Runs the story, records each shape it wrote in shapes.txt, and saves the story's store when the
// step says so. Returns what it did.
export async function writeNextStore(request: NextStoreRequest): Promise<SaveStep> {
  const scratch = await mkdtemp(join(tmpdir(), 'nixie-story-'));

  try {
    const story = await writeStory(scratch, request.parts);

    const shapesPath = join(request.folder, SAVED_FILES.shapes);

    await mkdir(request.folder, { recursive: true });

    const recorded = await readOptionalText(shapesPath);
    const names = await readdir(request.folder);

    const step = pickSaveStep({
      written: story.lines,
      recorded: recorded?.split('\n').filter((line) => line !== '') ?? [],
      stores: names.filter((name) => /^\d{4}$/u.test(name)),
      isFirst: request.isFirst,
    });

    // The store comes first, so a save that fails leaves its shapes unrecorded and can run again.
    if (step.kind === 'save') {
      await writeSavedStore(join(request.folder, step.store), story);
    }

    if (step.kind !== 'nothing') {
      await writeFile(shapesPath, `${step.lines.join('\n')}\n`);
    }

    return step;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
