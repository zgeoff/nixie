import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { manualClock } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { STORY_ROOT_KEY, STORY_START_MS } from './constants.ts';
import { readEventShapes } from './read-event-shapes.ts';
import { startStoredNixie } from './start-stored-nixie.ts';
import type { SavedRead, SavedReads, StoryPart } from './types.ts';

export interface WrittenStory {
  // The part's feature, which names its folder in a saved store.
  readonly feature: string;
  readonly dataPath: string;
  readonly saved: SavedReads;

  // The line of shapes.txt for each shape that the story wrote.
  readonly lines: readonly string[];
}

// Copies a new install of nixie into a new folder and writes the part's events there. Then acts the
// part's reads, and stops nixie, so the data file holds the whole store. dataKeys holds each
// feature's paths, because a part also writes events of the features that its own works with.
export async function writeStory(
  folder: string,
  part: StoryPart,
  dataKeys: ReadonlyMap<string, readonly string[]>,
): Promise<WrittenStory> {
  const clock = manualClock(STORY_START_MS);

  await mkdir(folder, { recursive: true });

  const store = await writeInstalledStore(folder, STORY_START_MS, STORY_ROOT_KEY);

  const dataPath = store.dataPath;

  const start = async () => {
    const started = await startStoredNixie({
      dataPath,
      clock,
      purpose: 'write',
      onCommitHookError: throwHookError,
    });

    invariant(started.kind === 'started', () => `not started: ${JSON.stringify(started)}`);

    return started;
  };

  const throwAnswersIssue = () => {
    const issue = nixie.findAnswersIssue();

    if (issue !== null) {
      throw new Error(`the ${part.feature} part went wrong: ${issue}`);
    }
  };

  let nixie = await start();

  const reads: SavedRead[] = [];
  let lines: readonly string[] = [];

  try {
    await part.write({
      act: (operation, input) => nixie.act(operation, input),
      runWorker: (name) => nixie.runWorker(name),
      advance: clock.advance,
      queueAnswers: (...answers) => {
        nixie.queueAnswers(...answers);
      },
      restart: async () => {
        throwAnswersIssue();

        await nixie.stop();

        nixie = await start();
      },
    });

    throwAnswersIssue();

    for (const read of part.reads) {
      const output = await nixie.act(read.operation, read.input);

      reads.push({ ...read, output });
    }

    lines = await readEventShapes(nixie.source, dataKeys);
  } finally {
    await nixie.stop();
  }

  // A write-ahead log left beside the data file holds commits that a copy of the file would miss.
  invariant(!existsSync(`${dataPath}-wal`), 'the story left a write-ahead log');

  return { feature: part.feature, dataPath, saved: { atMs: clock.now(), reads }, lines };
}

function throwHookError(error: unknown): never {
  throw error;
}
