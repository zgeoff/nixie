import type { CopyMark } from '@heynixie/backup-set';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createBackups } from '../create-backups.ts';
import type { BackupSource, BackupsOptions, OpenedCopy } from '../types.ts';
import { createTestStaging } from './create-test-staging.ts';

const HOUR_MS = 3_600_000;
const START_MS = Date.UTC(2031, 2, 3, 9);

export interface BackupsHostOptions {
  // Off stages nothing. On by default.
  readonly isOff?: true;

  // Every ask for a backup needs an answer. By default it goes through.
  readonly asksForBackup?: true;

  // running starts the worker's loop. By default the test runs each round.
  readonly workers?: 'running';
}

// The backups feature on the real kernel, with the folder and the job in memory, a set due each hour,
// and a second feature whose notes a test can forget.
export async function startBackupsHost(options: BackupsHostOptions = {}) {
  const staging = createTestStaging();
  const logged: unknown[] = [];

  const store: { lineID: string; readHeadSeq: () => Promise<number> } = {
    lineID: 'own',
    readHeadSeq: () => Promise.resolve(0),
  };

  // Whether the files folder lacks files that nixie keeps.
  const folder = { lacksFiles: false };

  // What the newest pair in storage opens as, and which files nixie keeps.
  const pair: { opened: OpenedCopy; keptFiles: readonly string[] } = {
    opened: { kind: 'opens', takenAtMs: START_MS },
    keptFiles: [],
  };

  // The host makes its clock as it starts, after the parts that read it.
  const time: { readNow: () => number } = { readNow: () => START_MS };

  const source: BackupSource = {
    everyMs: HOUR_MS,
    staging,
    copyStore: async (): Promise<CopyMark> => {
      const logSeq = await store.readHeadSeq();

      return { copyID: 'copy', logSeq, lines: [{ lineID: store.lineID, fromSeq: 0 }] };
    },
    probeLacksFiles: () => Promise.resolve(folder.lacksFiles),
    readLineID: () => Promise.resolve(store.lineID),
    openCopy: () => Promise.resolve(pair.opened),
  };

  const createParts = () => {
    const parts: BackupsOptions = {
      source: options.isOff === true ? null : source,
      clock: { now: () => time.readNow(), sleep: () => Promise.resolve() },
      listKeptFiles: () => Promise.resolve(pair.keptFiles),
      readZone: () => Promise.resolve('Pacific/Auckland'),
    };

    return { backups: createBackups(parts), shed: buildShed() };
  };

  const first = createParts();

  const started = await startTestHost({
    features: [first.backups.feature, first.shed],
    startMs: START_MS,
    log: (event, fields) => {
      logged.push([event, fields]);
    },
    ...(options.workers === undefined ? {} : { workers: options.workers }),
    policy: (_wired, input) =>
      Promise.resolve({
        kind:
          options.asksForBackup === true &&
          input.operation === 'backups.stage' &&
          input.check.kind === 'new'
            ? 'ask'
            : 'allow',
        reason: { text: 'the shed rules', credits: [] },
      }),
  });

  const running = { ...first, host: started };

  time.readNow = started.clock.now;
  store.readHeadSeq = () => running.host.read(running.shed, (tx) => tx.readHeadSeq());

  // A start's health asks each part at once, and the backups count their waits from then.
  const askHealth = () => running.backups.check.check(new AbortController().signal);

  await askHealth();

  const startNext = async (how: 'restart' | 'crash') => {
    const next = createParts();

    running.host = await running.host[how]([next.backups.feature, next.shed]);

    running.backups = next.backups;
    running.shed = next.shed;

    await askHealth();
  };

  return {
    staging,
    store,
    pair,
    folder,
    logged,
    startMs: START_MS,
    restart: () => startNext('restart'),
    advanceHours: (hours: number) => {
      started.clock.advance(hours * HOUR_MS);
    },
    stage: () => running.host.capability().act('backups.stage', {}),
    approve: async (actionID: string) => {
      const you = running.host.capability();

      const questions = await you.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the open questions are read');

      const question = questions.value.find((one) => one.actionID === actionID);

      invariant(question?.description.kind === 'drawn', 'the action has a card');

      return you.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },

    // What the host does before it passes on an ask for a backup.
    recordReceipts: () =>
      running.backups.recordReceipts(running.host.host, (event, fields) => {
        logged.push([event, fields]);
      }),
    pause: () => running.host.capability().act('kernel.pause', {}),
    resume: () => running.host.capability().act('kernel.resume', {}),
    round: () => running.host.runWorker('backups.stage'),
    writeRestored: (copyID: string) => running.host.writeRestored({ copyID, takenAtMs: START_MS }),
    readKind: (kind: string) => running.host.readKindPayloads(kind),
    readWaiting: () =>
      running.host.read(running.shed, (tx) => running.backups.waiting.read(tx.wired)),
    readHealth: askHealth,
    readHasLooked: () => running.backups.check.hasLooked(),
    read: async () => {
      const result = await running.host.capability().act('backups.read', {});

      invariant(result.kind === 'done', 'the backups are read');

      return result.value;
    },

    // Keeps a note, and forgets it.
    forgetNote: async () => {
      const you = running.host.capability();

      const noted = await you.act('shed.note', {});

      invariant(noted.kind === 'done', 'the note is kept');

      const forgotten = await you.act('kernel.forget', {
        subject: { type: 'shed.note', id: noted.value },
      });

      invariant(forgotten.kind === 'done', 'the note is forgotten');
    },
    publish: (set: number) => {
      staging.answer({ format: 1, set, outcome: 'published', publish: set });
    },
    fail: (set: number, failure: string) => {
      staging.answer({ format: 1, set, outcome: 'failed', failure });
    },
  };
}

function buildShed() {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { note: { shortIDPrefix: 'nte', forget: 'plain' } },
    migrations: [],
  });

  return kit.feature({
    projections: [
      kit.projection({
        name: 'notes',
        version: 1,
        kinds: ['shed.noted'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    operations: {
      'shed.note': kit.operation({
        description: 'Keeps a note.',
        input: z.object({}),
        output: z.string(),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Keep a note', fields: [] }),
        apply: async (tx) => {
          const subject = tx.newSubject('shed.note');

          await tx.append({
            kind: 'shed.noted',
            subject,
            copies: [],
            payload: { words: 'the spade is bent' },
          });

          return done(subject.id);
        },
      }),
    },
  });
}
