import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestStaging } from '@heynixie/backups/test-utils';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { createStandInService } from '@heynixie/coding/test-utils';
import { createFakeDesktop } from '@heynixie/computer/test-utils';
import type { Log } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createLog } from '@heynixie/logger';
import { createFastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
import { createGrokStandIn } from '@heynixie/speech-xai/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { buildCheckoutPage } from '../../computer/test-utils/build-checkout-page.ts';
import { readInstalledStore } from '../../test-utils/read-installed-store.ts';
import { writeStoreCopy } from '../../test-utils/write-store-copy.ts';
import { AGENT_STORY } from './agent-story.ts';
import { answerStoryFill } from './answer-story-fill.ts';
import { buildSignUpPage } from './build-sign-up-page.ts';
import {
  STORY_CHECKOUT,
  STORY_ROOT_KEY,
  STORY_SIGN_UP,
  STORY_SITE,
  STORY_START_MS,
  STORY_STUCK_CHECKOUT,
} from './constants.ts';
import { markTexts } from './mark-texts.ts';
import { readEventShapes } from './read-event-shapes.ts';
import { startStoredNixie } from './start-stored-nixie.ts';
import type { SavedRead, SavedReads, StoryPart, StoryRead } from './types.ts';
import { writeRestoredBackup } from './write-restored-backup.ts';
import { writeStoryBackup } from './write-story-backup.ts';

// Every part starts at the same instant with the key that opens saved stores.
await readInstalledStore(STORY_START_MS, STORY_ROOT_KEY);

// The first story in a process builds what later ones reuse: its test grew 290 MiB on CI, past the
// unit lane's 200 MiB limit, and 8 MiB when it ran later. The agent part, which runs the most kinds
// of turn, pays that here, before any part's test.
await writeWarmStory();

export interface WrittenStory {
  // The part's name, which names its folder in a saved store.
  readonly name: string;
  readonly dataPath: string;
  readonly saved: SavedReads;

  // The line of shapes.txt for each shape that the story wrote.
  readonly lines: readonly string[];

  // Every line that nixie logs after its install, those of the lowest level too.
  readonly logged: readonly string[];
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
  const partName = part.name ?? part.feature;

  await mkdir(folder, { recursive: true });

  const store = await writeStoreCopy(folder, STORY_START_MS, STORY_ROOT_KEY);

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

  const dataPath = store.dataPath;
  const boxes = createFakeCodeRuntime(runFakeLines);

  const desktop = await createFakeDesktop(boxes);

  desktop.web.set(STORY_SITE, {});
  desktop.web.set(STORY_SIGN_UP, buildSignUpPage());
  desktop.web.set(STORY_CHECKOUT, buildCheckoutPage(STORY_CHECKOUT));
  desktop.web.set(STORY_STUCK_CHECKOUT, buildCheckoutPage(STORY_STUCK_CHECKOUT));

  desktop.reply = (ask) => answerStoryFill(desktop, ask);

  const coding = createStandInService({ now: clock.now });
  const staging = createTestStaging();
  const mailbox = createFastmailMailbox(clock.now);
  const speech = createGrokStandIn();

  const start = async () => {
    const started = await startStoredNixie({
      dataPath,
      clock,
      purpose: 'write',
      runtime: desktop.runtime,
      codingService: coding.service,
      staging,
      mailbox,
      speech,
      ...(part.origin === undefined ? {} : { origin: part.origin }),
      log,
    });

    invariant(started.kind === 'started', () => `not started: ${JSON.stringify(started)}`);

    return started;
  };

  // Throws unless the model gave every answer queued, and waits for the writes that nixie makes on its
  // own.
  const finishRunning = async () => {
    const issue = nixie.findAnswersIssue();

    if (issue !== null) {
      throw new Error(`the ${partName} part went wrong: ${issue}`);
    }

    await nixie.finishWrites();
  };

  const place = { dataPath, folder: join(folder, 'backup'), clock, log };

  let nixie = await start();

  const stop = async () => {
    try {
      await desktop[Symbol.asyncDispose]();
    } finally {
      await nixie.stop();
    }
  };

  const added: StoryRead[] = [];
  const reads: SavedRead[] = [];
  let lines: readonly string[] = [];

  try {
    await part.write(
      markTexts({
        act: (operation, input) => nixie.act(operation, input),
        actAs: (caller, operation, input) => nixie.actAs(caller, operation, input),
        actOn: (sessionID, operation, input, presence) =>
          nixie.actOn(sessionID, operation, input, presence),
        checkToken: (token) => nixie.checkToken(token),
        upload: (file) => nixie.upload(file),
        devices: () => nixie.devices(),
        finishSignIn: (input) => nixie.finishSignIn(input),
        openLiveView: () => nixie.openLiveView(),
        followScreen: (sessionID, screenID) => nixie.followScreen(sessionID, screenID),
        runWorker: (name) => nixie.runWorker(name),
        failWorker: (name, reason) => nixie.failWorker(name, reason),
        openSound: (callID) => {
          nixie.openSound(callID);
        },
        speech,
        addRead: (read) => {
          added.push(read);
        },
        advance: clock.advance,
        queueAnswers: (...answers) => {
          nixie.queueAnswers(...answers);
        },
        readLastSeen: () => nixie.readLastSeen(),
        restart: async () => {
          await finishRunning();
          await stop();

          nixie = await start();
        },
        loseSandboxes: () => {
          boxes.held.clear();
        },
        finishWrites: () => nixie.finishWrites(),
        coding,
        mailbox,
        backupJob: staging,
        restoreBackup: async () => {
          await finishRunning();
          await writeStoryBackup(nixie.source.store, place);
          await stop();
          await writeRestoredBackup(place);
          await rm(place.folder, { recursive: true });

          nixie = await start();
        },
      }),
    );

    await finishRunning();

    for (const read of [...part.reads, ...added]) {
      const output = await nixie.act(read.operation, read.input);

      reads.push({ ...read, output });
    }

    lines = await readEventShapes(nixie.source, dataKeys);
  } finally {
    await stop();
  }

  // A write-ahead log left beside the data file holds commits that a copy of the file would miss.
  invariant(!existsSync(`${dataPath}-wal`), 'the story left a write-ahead log');

  const saved = {
    atMs: clock.now(),
    ...(part.origin === undefined ? {} : { origin: part.origin }),
    reads,
  };

  return { name: partName, dataPath, saved, lines, logged };
}

// Writes the agent part in a folder that it then removes.
async function writeWarmStory(): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-story-warm-'));

  try {
    await writeStory(join(folder, 'story'), AGENT_STORY, new Map());
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
