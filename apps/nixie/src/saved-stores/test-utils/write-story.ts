import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Clock, Log } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createLog } from '@heynixie/logger';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { installNixieHost } from '../../start/install-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { STORY_ROOT_KEY, STORY_START_MS } from './constants.ts';
import { markTexts } from './mark-texts.ts';
import { readEventShapes } from './read-event-shapes.ts';
import { startStoredNixie } from './start-stored-nixie.ts';
import type { StoredNixie } from './start-stored-nixie.ts';
import type { SavedRead, SavedReads, StoryPart } from './types.ts';
import { writeRestoredBackup } from './write-restored-backup.ts';
import { writeStoryBackup } from './write-story-backup.ts';

export interface WrittenStory {
  // The part's feature, which names its folder in a saved store.
  readonly feature: string;
  readonly dataPath: string;
  readonly saved: SavedReads;

  // The line of shapes.txt for each shape that the story wrote.
  readonly lines: readonly string[];

  // Every line of nixie's log, those of the lowest level too.
  readonly logged: readonly string[];
}

// Installs nixie in a new folder and writes the part's events there. Then acts the part's reads, and
// stops nixie, so the data file holds the whole store. dataKeys holds each feature's paths, because
// a part also writes events of the features that its own works with.
export async function writeStory(
  folder: string,
  part: StoryPart,
  dataKeys: ReadonlyMap<string, readonly string[]>,
): Promise<WrittenStory> {
  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');
  const clock = manualClock(STORY_START_MS);

  await mkdir(folder, { recursive: true });
  await writeFile(rootKeyPath, STORY_ROOT_KEY, { mode: 0o600 });

  const logged: string[] = [];

  const writeLine = createLog({
    write: (text) => {
      logged.push(text);
    },
    clock,
    level: 'debug',
  });

  const log: Log = (event, fields, level) => {
    writeLine(event, fields, level);
    throwHookFailure(event, fields);
  };

  const installed = await installNixieHost(
    { dataPath, rootKeyPath, zone: 'UTC' },
    { clock, ids: systemIDs, log },
  );

  invariant(installed.kind === 'installed', () => `not installed: ${JSON.stringify(installed)}`);

  const place = { dataPath, folder: join(folder, 'backup'), clock, log };
  const running = { nixie: await startStoryNixie(dataPath, clock, log) };
  const reads: SavedRead[] = [];
  let lines: readonly string[] = [];

  const finishPart = async (): Promise<void> => {
    const issue = running.nixie.findAnswersIssue();

    if (issue !== null) {
      throw new Error(`the ${part.feature} part went wrong: ${issue}`);
    }

    await running.nixie.finishWrites();
  };

  try {
    await part.write(
      markTexts({
        act: (operation, input) => running.nixie.act(operation, input),
        runWorker: (name) => running.nixie.runWorker(name),
        failWorker: (name, reason) => running.nixie.failWorker(name, reason),
        advance: clock.advance,
        queueAnswers: (...answers) => {
          running.nixie.queueAnswers(...answers);
        },
        restoreBackup: async () => {
          await finishPart();
          await writeStoryBackup(running.nixie.source.store, place);

          await running.nixie.stop();

          await writeRestoredBackup(place);
          await rm(place.folder, { recursive: true });

          running.nixie = await startStoryNixie(dataPath, clock, log);
        },
      }),
    );

    await finishPart();

    for (const read of part.reads) {
      const output = await running.nixie.act(read.operation, read.input);

      reads.push({ ...read, output });
    }

    lines = await readEventShapes(running.nixie.source, dataKeys);
  } finally {
    await running.nixie.stop();
  }

  // A write-ahead log left beside the data file holds commits that a copy of the file would miss.
  invariant(!existsSync(`${dataPath}-wal`), 'the story left a write-ahead log');

  return { feature: part.feature, dataPath, saved: { atMs: clock.now(), reads }, lines, logged };
}

type StartedNixie = Extract<StoredNixie, { kind: 'started' }>;

async function startStoryNixie(dataPath: string, clock: Clock, log: Log): Promise<StartedNixie> {
  const nixie = await startStoredNixie({ dataPath, clock, purpose: 'write', log });

  invariant(nixie.kind === 'started', () => `not started: ${JSON.stringify(nixie)}`);

  return nixie;
}
