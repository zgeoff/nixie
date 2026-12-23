import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Log } from '@heynixie/kernel';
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
import type { SavedRead, SavedReads, StoryPart, StoryRead } from './types.ts';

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

  const nixie = await startStoredNixie({
    dataPath,
    clock,
    purpose: 'write',
    log,
  });

  invariant(nixie.kind === 'started', () => `not started: ${JSON.stringify(nixie)}`);

  const added: StoryRead[] = [];
  const reads: SavedRead[] = [];
  let lines: readonly string[] = [];

  try {
    await part.write(
      markTexts({
        act: nixie.act,
        actAs: nixie.actAs,
        actOn: nixie.actOn,
        recordUse: nixie.recordUse,
        writeUpload: nixie.writeUpload,
        runWorker: nixie.runWorker,
        addRead: (read) => {
          added.push(read);
        },
        advance: clock.advance,
        queueAnswers: nixie.queueAnswers,
      }),
    );

    const issue = nixie.findAnswersIssue();

    if (issue !== null) {
      throw new Error(`the ${part.feature} part went wrong: ${issue}`);
    }

    for (const read of [...part.reads, ...added]) {
      const output = await nixie.act(read.operation, read.input);

      reads.push({ ...read, output });
    }

    lines = await readEventShapes(nixie.source, dataKeys);
  } finally {
    await nixie.stop();
  }

  // A write-ahead log left beside the data file holds commits that a copy of the file would miss.
  invariant(!existsSync(`${dataPath}-wal`), 'the story left a write-ahead log');

  return { feature: part.feature, dataPath, saved: { atMs: clock.now(), reads }, lines, logged };
}
