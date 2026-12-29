import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readOptionalText } from '@zgeoff/std';
import { withFileLock } from '@zgeoff/std/with-file-lock';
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

    await mkdir(request.folder, { recursive: true });

    const locked = await withFileLock(
      join(request.folder, '.shapes.lock'),
      () => writeStoreStep(request, stories),
      { waitMs: 30_000 },
    );

    if (locked.kind === 'busy') {
      throw new Error(`Timed out waiting to write saved stores in ${request.folder}`);
    }

    return locked.value;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function writeStoreStep(
  request: NextStoreRequest,
  stories: readonly WrittenStory[],
): Promise<SaveStep> {
  const shapesPath = join(request.folder, SAVED_FILES.shapes);

  const names = await readdir(request.folder);

  const stores = names.filter((name) => /^\d{4}$/u.test(name));
  const newest = stores.toSorted().at(-1);

  const recordedText = await readOptionalText(shapesPath);

  let recorded = splitShapeLines(recordedText);

  if (newest !== undefined) {
    const pendingPath = join(request.folder, newest, SAVED_FILES.pendingShapes);

    const pending = await readOptionalText(pendingPath);

    if (pending !== undefined) {
      recorded = [...new Set([...recorded, ...splitShapeLines(pending)])].toSorted();

      await writeRecoveredShapes(request.folder, recorded);
      await rm(pendingPath, { force: true });
    }
  }

  const step = pickSaveStep({
    written: stories,
    recorded,
    stores,
    isFirst: request.isFirst,
  });

  if (step.kind === 'save') {
    const folder = join(request.folder, step.store);

    await writeSavedStore(
      folder,
      stories.filter((story) => step.parts.includes(story.name)),
      `${step.lines.join('\n')}\n`,
    );

    await rename(join(folder, SAVED_FILES.pendingShapes), shapesPath);
  } else if (step.kind === 'rewrite') {
    await writeFile(shapesPath, `${step.lines.join('\n')}\n`);
  }

  return step;
}

function splitShapeLines(text: string | undefined): readonly string[] {
  return text?.split('\n').filter((line) => line !== '') ?? [];
}

async function writeRecoveredShapes(folder: string, lines: readonly string[]): Promise<void> {
  const staging = await mkdtemp(join(folder, '.shapes-'));

  try {
    const partial = join(staging, SAVED_FILES.shapes);

    await writeFile(partial, `${lines.join('\n')}\n`);
    await rename(partial, join(folder, SAVED_FILES.shapes));
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
