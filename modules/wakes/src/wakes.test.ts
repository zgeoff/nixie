import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { createLettersFeature } from './test-utils/create-letters-feature.ts';
import type { HostLetter } from './test-utils/create-letters-feature.ts';
import { createReaderFeature } from './test-utils/create-reader-feature.ts';
import type { ReaderStep } from './test-utils/create-reader-feature.ts';
import { createTextsFeature } from './test-utils/create-texts-feature.ts';
import type { HeardText } from './test-utils/create-texts-feature.ts';
import { wakes } from './wakes.ts';

interface LetterMatch {
  readonly sender?: string;
}

async function setupTest() {
  const outside: { letters: HostLetter[]; texts: HeardText[]; isCut: boolean } = {
    letters: [],
    texts: [],
    isCut: false,
  };

  const steps: { threadID: string; heard: readonly string[] }[] = [];
  const script: { onStep: ReaderStep | null } = { onStep: null };

  const createParts = () => {
    const letters = createLettersFeature({
      host: {
        readAfter: (place) =>
          Promise.resolve({ place: outside.letters.length, letters: outside.letters.slice(place) }),
        post: () => Promise.resolve({ exchange: 'exchange-1' }),
      },
      pickThreadID: (cause) => {
        const thread = cause.find((subject) => subject.type === 'threads.thread');

        invariant(thread !== undefined, 'only a thread answers letters here');

        return thread.id;
      },
      beforeDeliver: () => {
        if (outside.isCut) {
          throw new Error('cut');
        }
      },
    });

    const texts = createTextsFeature(() => outside.texts);

    const reader = createReaderFeature(async (threadID, heard, step) => {
      steps.push({ threadID, heard });

      await script.onStep?.(threadID, heard, step);
    });

    const threading = threads({
      actorID: 'owner',
      userID: 'user',
      operationsFor: () => ['letters.reply'],
      exchange: { limit: 4, tells: 'home' },
    });

    return {
      letters,
      texts,
      reader,
      features: [letters.feature, texts.feature, reader.feature] as const,
      services: [threading, wakes()],
    };
  };

  const current = { parts: createParts() };

  const first = await startTestHost({
    features: current.parts.features,
    services: current.parts.services,
    startMs: 1_800_000_000_000,
  });

  const running = { host: first };

  return {
    clock: first.clock,
    outside,
    steps,
    script,
    open: (id: string) =>
      running.host.write(current.parts.reader.feature, (tx) =>
        current.parts.reader.work.open(tx.wired, { id, name: id, cause: [] }),
      ),
    end: (id: string) =>
      running.host.write(current.parts.reader.feature, (tx) =>
        current.parts.reader.work.finish(tx.wired, id, { leave: 'ended' }),
      ),
    rest: (id: string) =>
      running.host.write(current.parts.reader.feature, (tx) =>
        current.parts.reader.work.finish(tx.wired, id, { leave: 'resting' }),
      ),
    begin: (id: string) =>
      running.host.write(current.parts.reader.feature, (tx) =>
        current.parts.reader.work.begin(tx.wired, id, { run: { type: 'reader.run', id: 'run-1' } }),
      ),
    setLetterRule: (match: LetterMatch, threadID: string, windowMs = 10 * 60_000) =>
      running.host.write(current.parts.letters.feature, (tx) =>
        current.parts.letters.rules.set(tx.wired, {
          match,
          threadID,
          sinceMs: tx.nowMs,
          untilMs: null,
          windowMs,
        }),
      ),
    setTextRule: (words: string, threadID: string) =>
      running.host.write(current.parts.texts.feature, (tx) =>
        current.parts.texts.rules.set(tx.wired, {
          match: { words },
          threadID,
          sinceMs: tx.nowMs,
          untilMs: null,
          windowMs: 10 * 60_000,
        }),
      ),
    readLetterRules: () =>
      running.host.read(current.parts.letters.feature, (tx) =>
        current.parts.letters.rules.readRules(tx.wired),
      ),
    readTextRules: () =>
      running.host.read(current.parts.texts.feature, (tx) =>
        current.parts.texts.rules.readRules(tx.wired),
      ),
    cancelLetterRule: (ruleID: string) =>
      running.host.write(current.parts.letters.feature, (tx) =>
        current.parts.letters.rules.cancel(tx.wired, ruleID),
      ),
    mail: (hostID: string, sender = 'ada', exchange = 'other') => {
      outside.letters.push({
        hostID,
        atMs: first.clock.now(),
        sender,
        subject: hostID,
        exchange,
      });
    },
    text: (id: string, words: string) => {
      outside.texts.push({ id, atMs: first.clock.now(), number: '555', words });
    },
    pollLetters: () => running.host.runWorker('letters.poll'),
    pollTexts: () => running.host.runWorker('texts.poll'),
    runThreads: () => running.host.runWorker('threads.reader-1'),
    forgetFirstLetter: async () => {
      const [letter] = await running.host.read(current.parts.letters.feature, (tx) =>
        current.parts.letters.readLetterIDs(tx),
      );

      await running.host
        .capability()
        .actUnchecked('letters.forget', { letterID: letter?.letter_id ?? '' });
    },
    restart: async () => {
      current.parts = createParts();

      running.host = await running.host.restart(current.parts.features, current.parts.services);
    },
  };
}

test('it wakes one thread for two sources that know nothing of each other', async () => {
  const ctx = await setupTest();

  await ctx.open('home');
  await ctx.setLetterRule({ sender: 'ada' }, 'home');
  await ctx.setTextRule('gate', 'home');

  ctx.mail('seed order');
  ctx.mail('newsletter', 'bob');
  ctx.text('text-1', 'the gate is open');

  await ctx.pollLetters();
  await ctx.pollTexts();
  await ctx.runThreads();

  expect(ctx.steps).toStrictEqual([
    {
      threadID: 'home',
      heard: ['letter from ada: seed order', 'text: the gate is open'],
    },
  ]);
});

test('it keeps the rules of each source apart', async () => {
  const ctx = await setupTest();

  await ctx.open('home');

  const set = await ctx.setLetterRule({ sender: 'ada' }, 'home');
  const texts = await ctx.readTextRules();
  const letters = await ctx.readLetterRules();

  expect({ texts, letters: letters.map((rule) => rule.ruleID) }).toStrictEqual({
    texts: [],
    letters: ['ruleID' in set ? set.ruleID : ''],
  });
});

test('it wakes at once for the first of a burst, and once for the rest when the window ends', async () => {
  const ctx = await setupTest();

  await ctx.open('home');
  await ctx.setLetterRule({}, 'home');

  ctx.mail('one');

  await ctx.pollLetters();
  await ctx.runThreads();

  ctx.clock.advance(60_000);
  ctx.mail('two');

  await ctx.pollLetters();

  ctx.clock.advance(60_000);
  ctx.mail('three');

  await ctx.pollLetters();

  const nextAtMs = await ctx.runThreads();

  const beforeEnd = ctx.steps.length;

  ctx.clock.advance(8 * 60_000);

  await ctx.runThreads();

  expect({
    beforeEnd,
    waitMs: (nextAtMs ?? 0) - 1_800_000_000_000,
    steps: ctx.steps,
  }).toStrictEqual({
    beforeEnd: 1,
    waitMs: 10 * 60_000,
    steps: [
      { threadID: 'home', heard: ['letter from ada: one'] },
      { threadID: 'home', heard: ['letter from ada: two', 'letter from ada: three'] },
    ],
  });
});

test('it starts a window of its own for the news after a held wake', async () => {
  const ctx = await setupTest();

  await ctx.open('home');
  await ctx.setLetterRule({}, 'home');

  ctx.mail('one');

  await ctx.pollLetters();

  ctx.mail('two');

  await ctx.pollLetters();

  ctx.clock.advance(10 * 60_000);

  await ctx.runThreads();

  ctx.mail('three');

  await ctx.pollLetters();

  const nextAtMs = await ctx.runThreads();

  expect(nextAtMs).toBe(1_800_000_000_000 + 20 * 60_000);
});

test('it wakes nobody for a letter forgotten before its wake, and says later that one was', async () => {
  const ctx = await setupTest();

  await ctx.open('home');
  await ctx.setLetterRule({}, 'home');

  ctx.mail('one');

  await ctx.pollLetters();
  await ctx.forgetFirstLetter();
  await ctx.runThreads();

  const woken = ctx.steps.length;

  ctx.clock.advance(10 * 60_000);
  ctx.mail('two');

  await ctx.pollLetters();
  await ctx.runThreads();

  expect({ woken, steps: ctx.steps }).toStrictEqual({
    woken: 0,
    steps: [{ threadID: 'home', heard: ['forgotten', 'letter from ada: two'] }],
  });
});

test('it loses nothing and repeats nothing when it is cut between keeping a letter and delivering it', async () => {
  const ctx = await setupTest();

  await ctx.open('home');
  await ctx.setLetterRule({}, 'home');

  ctx.mail('one');

  ctx.outside.isCut = true;

  const cut = await Promise.allSettled([ctx.pollLetters()]);

  ctx.outside.isCut = false;

  await ctx.restart();
  await ctx.pollLetters();
  await ctx.pollLetters();
  await ctx.runThreads();

  expect({ cut: cut.map((entry) => entry.status), steps: ctx.steps }).toStrictEqual({
    cut: ['rejected'],
    steps: [{ threadID: 'home', heard: ['letter from ada: one'] }],
  });
});

test('it keeps a held wake across a restart', async () => {
  const ctx = await setupTest();

  await ctx.open('home');
  await ctx.setLetterRule({}, 'home');

  ctx.mail('one');

  await ctx.pollLetters();
  await ctx.runThreads();

  ctx.mail('two');

  await ctx.pollLetters();
  await ctx.restart();

  ctx.clock.advance(10 * 60_000);

  await ctx.runThreads();

  expect(ctx.steps.at(-1)).toStrictEqual({ threadID: 'home', heard: ['letter from ada: two'] });
});

test('it ends a rule whose thread ended, and delivers nothing', async () => {
  const ctx = await setupTest();

  await ctx.open('task-1');
  await ctx.setLetterRule({}, 'task-1');
  await ctx.end('task-1');

  ctx.mail('one');

  await ctx.pollLetters();

  const rules = await ctx.readLetterRules();

  expect(rules).toStrictEqual([]);
});

test('it keeps news for a thread that rests between runs', async () => {
  const ctx = await setupTest();

  await ctx.open('task-1');
  await ctx.setLetterRule({}, 'task-1');
  await ctx.rest('task-1');

  ctx.mail('one');

  await ctx.pollLetters();
  await ctx.runThreads();

  const whileResting = ctx.steps.length;

  await ctx.begin('task-1');
  await ctx.runThreads();

  expect({ whileResting, steps: ctx.steps }).toStrictEqual({
    whileResting: 0,
    steps: [{ threadID: 'task-1', heard: ['letter from ada: one'] }],
  });
});

test.each(['ended', 'unknown'])('it refuses a rule for an %s thread', async (id) => {
  const ctx = await setupTest();

  await ctx.open('ended');
  await ctx.end('ended');

  const set = await ctx.setLetterRule({}, id);

  expect(set).toStrictEqual({ kind: 'no-thread' });
});

test('it gives a rule set again its new times, under the same ID', async () => {
  const ctx = await setupTest();

  await ctx.open('home');

  const set = await ctx.setLetterRule({ sender: 'ada' }, 'home');
  const again = await ctx.setLetterRule({ sender: 'ada' }, 'home', 60_000);
  const rules = await ctx.readLetterRules();

  expect({ again, windows: rules.map((rule) => rule.windowMs) }).toStrictEqual({
    again: { kind: 'replaced', ruleID: 'ruleID' in set ? set.ruleID : '' },
    windows: [60_000],
  });
});

test('it wakes nobody for a cancelled rule', async () => {
  const ctx = await setupTest();

  await ctx.open('home');

  const set = await ctx.setLetterRule({}, 'home');

  const ruleID = 'ruleID' in set ? set.ruleID : '';

  await ctx.cancelLetterRule(ruleID);

  ctx.mail('one');

  await ctx.pollLetters();
  await ctx.runThreads();

  expect(ctx.steps).toStrictEqual([]);
});

test('it wakes the thread that sent a letter when someone answers it', async () => {
  const ctx = await setupTest();

  ctx.script.onStep = async (_threadID, heard, step) => {
    if (heard.includes('letter from ada: one')) {
      await step.act('reply', 'letters.reply', { words: 'yes please' });
    }
  };

  await ctx.open('home');
  await ctx.open('task-1');
  await ctx.setLetterRule({ sender: 'ada' }, 'task-1');

  ctx.mail('one');

  await ctx.pollLetters();
  await ctx.runThreads();

  ctx.mail('an answer', 'carol', 'exchange-1');

  await ctx.pollLetters();
  await ctx.runThreads();

  expect(ctx.steps.at(-1)).toStrictEqual({
    threadID: 'task-1',
    heard: ['letter from carol: an answer'],
  });
});
