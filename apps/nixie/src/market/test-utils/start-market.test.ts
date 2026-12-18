import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import { PNG } from '@heynixie/files/test-utils';
import { field } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { openNetwork } from '@heynixie/network';
import { createLockKey, createStandInBrowser } from '@heynixie/secrets/test-utils';
import { COPY_FILES, restoreStoreCopy, writeStoreCopy } from '@heynixie/store-sqlite';
import type { DeskModel, HeardText } from '@heynixie/threads/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startMarket } from './start-market.ts';

async function setupTest() {
  const startMs = Date.UTC(2031, 2, 3, 9);
  const entries = z.array(z.object({ text: z.string() }));
  const recordPage = z.object({ value: z.object({ entries }) });
  const folder = mkdtempSync(join(tmpdir(), 'nixie-market-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const clock = manualClock(startMs);
  const browser = createStandInBrowser();

  const key = await createLockKey();

  browser.goTo('t1', { origin: 'https://shop.test', text: 'Paid with {E4}' });

  const outside: {
    texts: HeardText[];
    card: string;
    leaf: string;
    total: number;
    posted: unknown[];
  } = {
    total: 4,
    texts: [],
    leaf: '',
    card: '',
    posted: [],
  };

  // Each thread says what the story needs next, by the last thing it heard.
  const model: DeskModel = (transcript) => {
    const heard = transcript.at(-1) ?? '';

    if (heard === 'texts.arrived') {
      return Promise.resolve({
        text: '',
        calls: [{ id: 'read', operation: 'yard.fetch', input: { page: 'beans' } }],
      });
    }

    if (heard === 'heard: what did you do?') {
      return Promise.resolve({
        text: '',
        calls: [
          {
            id: 'look-back',
            operation: 'kernel.activity',
            input: { about: { type: 'threads.thread', id: 'task' } },
          },
        ],
      });
    }

    if (heard === 'the user: what leaf is this?') {
      return Promise.resolve({
        text: '',
        calls: [
          {
            id: 'bell',
            operation: 'bells.set',
            input: { threadID: 'home', words: 'the leaf has dried', inSeconds: 1800 },
          },
        ],
      });
    }

    if (heard === 'heard: the leaf has dried') {
      return Promise.resolve({
        text: '',
        calls: [
          {
            id: 'pass',
            operation: 'errands.tell',
            input: { to: 'task', words: 'look at this leaf', files: [outside.leaf] },
          },
        ],
      });
    }

    if (heard === 'heard: look at this leaf') {
      return Promise.resolve({
        text: '',
        calls: [
          { id: 'look', operation: 'shed.look', input: { file: outside.leaf } },
          { id: 'paint', operation: 'shed.paint', input: { subject: 'leaf' } },
        ],
      });
    }

    if (heard.startsWith('yard.fetch')) {
      return Promise.resolve({
        text: '',
        calls: [
          {
            id: 'ask',
            operation: 'errands.tell',
            input: { to: 'home', words: 'Which beans?' },
          },
        ],
      });
    }

    if (heard === 'heard: Which beans?') {
      return Promise.resolve({
        text: '',
        calls: [
          {
            id: 'reply',
            operation: 'errands.tell',
            input: { to: 'task', words: 'runner beans' },
          },
        ],
      });
    }

    if (heard === 'heard: runner beans') {
      return Promise.resolve({
        text: '',
        calls: [
          {
            id: 'pay',
            operation: 'purse.pay',
            input: { card: outside.card, tab: 't1', total: outside.total },
          },
        ],
      });
    }

    if (heard.includes('Paid with')) {
      return Promise.resolve({
        text: '',
        calls: [
          {
            id: 'letter',
            operation: 'errands.post',
            input: { to: 'ana@garden.test', text: 'Beans are due', html: '<b>Beans are due</b>' },
          },
        ],
      });
    }

    return Promise.resolve({ text: 'ok' });
  };

  // Real servers on this machine. The post office repeats what it was sent.
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);

      if (url.pathname === '/beans') {
        return new Response('Runner beans cost 4');
      }

      const letter: unknown = await request.json();

      outside.posted.push({ host: url.hostname, path: url.pathname, letter });

      return new Response(`posted by ${request.headers.get('authorization') ?? ''}`);
    },
  });

  onTestFinished(() => server.stop(true));

  const sites = {
    post: `http://post.test:${String(server.port)}`,
    pages: `http://pages.test:${String(server.port)}`,
  };

  // The private hosts the user allowed, each with the range it may answer from.
  const allowed = new Map([
    ['post.test', '127.0.0.1/32'],
    ['pages.test', '127.0.0.1/32'],
  ]);

  const network = openNetwork({
    resolveHost: () => Promise.resolve(['127.0.0.1']),
    deniedRanges: [],
  }).allowing((host) => Promise.resolve(allowed.get(host) ?? null));

  const start = async (name = 'nixie.db') => {
    const market = await startMarket({
      path: join(folder, name),
      clock,
      outside: {
        model,
        browser,
        readTexts: () => outside.texts,
        network,
        readPage: async (page) => {
          const reply = await network.fetch(`${sites.pages}/${page}`, {});

          return reply.text();
        },
      },
    });

    onTestFinished(async () => {
      await market.host.stop();
    });

    return market;
  };

  const market = await start();

  await market.allowEverything();
  await market.openThreads();
  await market.you.act('errands.connect', { token: 'token-parsley-1', site: sites.post });

  outside.card = await market.addLockedCard('4000001234567899', key);

  type Market = typeof market;

  const waitForCard = (on: Market, operation: string) =>
    waitFor(async () => {
      const questions = await on.readQuestions();

      const card = questions.find((question) => question.operation === operation);

      invariant(card !== undefined, `no card asks about ${operation} yet`);

      return card;
    });

  return {
    ...market,
    startMs,
    readTexts: (found: unknown) => recordPage.parse(found).value.entries.map((entry) => entry.text),
    taskID: field.id('threads.thread').parse('task'),
    start,
    clock,
    browser,
    outside,
    allowed,
    key,
    waitForCard,
    hearText: () => {
      outside.texts.push({
        id: 'text-1',
        atMs: clock.now(),
        number: '555',
        words: 'the beans are ready',
      });

      clock.advance(30_000);
    },
    copy: (on: Market, name: string) =>
      writeStoreCopy(on.store, {
        folder: join(folder, name),
        copyID: name,
        takenAtMs: clock.now(),
        apart: KEY_TABLES,
      }),
    restore: (data: string, keys: string) =>
      restoreStoreCopy({
        dataPath: join(folder, data, COPY_FILES.data),
        apartPath: join(folder, keys, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath: join(folder, 'restored.db'),
      }),
  };
}

test('it goes from a text to a payment, a late answer and an edited letter', async () => {
  const ctx = await setupTest();

  ctx.hearText();

  const payment = await ctx.waitForCard(ctx, 'purse.pay');

  // The run is over before the user answers, so the thread that started it hears.
  await ctx.finishRun();
  await ctx.approveWithTap(payment, ctx.outside.card, ctx.key);

  const letter = await ctx.waitForCard(ctx, 'errands.post');

  await ctx.answer(letter, {
    choice: 'approve',
    edits: [{ path: ['text'], value: 'Runner beans are due' }],
  });

  const home = await waitFor(async () => {
    const lines = await ctx.readTranscript('home');

    expect(lines.join('\n')).toEndWith('[secret removed]"}\nok');

    return lines;
  });

  const task = await ctx.readTranscript('task');

  // A step may take one late answer or two, so how often the desk says ok varies.
  const told = home.filter((line) => line !== 'ok' && line !== '');
  const done = task.filter((line) => line !== 'ok' && line !== '');

  expect({ told, task: done, posted: ctx.outside.posted, typed: ctx.browser.typed }).toStrictEqual({
    told: [
      'heard: Which beans?',
      'errands.tell: {"kind":"done","value":"accepted"}',
      'late of another thread: {"kind":"done","value":{"page":"Paid with [secret removed]"}}',
      'errands.post: {"kind":"asked"}',
      'late letter: {"kind":"done","value":"posted by Bearer [secret removed]"}',
    ],
    task: [
      'texts.arrived',
      'yard.fetch: {"kind":"done","value":"Runner beans cost 4"}',
      'errands.tell: {"kind":"done","value":"accepted"}',
      'heard: runner beans',
      'purse.pay: {"kind":"asked"}',
    ],
    posted: [
      {
        host: 'post.test',
        path: '/letters',
        letter: { to: 'ana@garden.test', text: 'Runner beans are due' },
      },
    ],
    typed: [{ control: 'E4', value: '4000001234567899' }],
  });
});

test('it waits out a pause of the task, keeps an approval given meanwhile, and pays once', async () => {
  const ctx = await setupTest();

  ctx.hearText();

  const payment = await ctx.waitForCard(ctx, 'purse.pay');

  await ctx.you.act('kernel.pause', { only: { type: 'threads.thread', id: 'task' } });

  const given = await ctx.answer(payment, { choice: 'approve' });

  const typedWhileHeld = ctx.browser.typed.length;

  await ctx.you.act('kernel.resume', { only: { type: 'threads.thread', id: 'task' } });

  // The kept approval came with no tap, so the payment asks for one, and then goes out.
  const again = await waitFor(async () => {
    const card = await ctx.waitForCard(ctx, 'purse.pay');

    expect(card.id).not.toBe(payment.id);

    return card;
  });

  await ctx.approveWithTap(again, ctx.outside.card, ctx.key);

  await waitFor(() => {
    expect(ctx.browser.typed).toHaveLength(1);
  });

  expect({ given: given.kind, typedWhileHeld, again: again.reason }).toMatchObject({
    given: 'kept',
    typedWhileHeld: 0,
    again: {
      reason: { text: 'it needs your passkey again before nixie can use a locked secret' },
    },
  });
});

test('it tells what happened and why, finds the words, and forgets the page', async () => {
  const ctx = await setupTest();

  ctx.hearText();

  await ctx.waitForCard(ctx, 'purse.pay');

  const readDay = async () => {
    const day = await ctx.you.act('kernel.activity', {
      fromMs: ctx.startMs,
      toMs: ctx.startMs + 86_400_000,
      about: { type: 'threads.thread', id: 'task' },
    });

    invariant(day.kind === 'done', 'the day reads');

    return day.value.records.map((record) => ({
      did: record.account?.sentence ?? null,
      why: record.cause.map((subject) => subject.id).join(' '),
      result: record.result,
    }));
  };

  const found = await ctx.you.act('threads.read', {
    thread: ctx.taskID,
    query: 'runner',
    include: ['others'],
  });

  const before = await readDay();

  await ctx.you.act('yard.forget', { page: 'beans' });

  const after = await readDay();

  expect({
    found: ctx.readTexts(found),
    before,
    after,
  }).toStrictEqual({
    found: ['runner beans'],
    before: [
      { did: 'Fetch beans', why: 'task beans run-1', result: 'done' },
      { did: 'Tell home: Which beans?', why: 'task beans run-1', result: 'done' },
      { did: 'Pay with the card.', why: 'task beans run-1', result: 'asked' },
    ],
    after: [
      { did: null, why: 'task beans run-1', result: 'done' },
      { did: 'Tell home: Which beans?', why: 'task beans run-1', result: 'done' },
      { did: 'Pay with the card.', why: 'task beans run-1', result: 'asked' },
    ],
  });
});

test('it starts a restored market held, keeps what was forgotten gone, and asks about a letter that may have gone', async () => {
  const ctx = await setupTest();

  ctx.hearText();

  await ctx.waitForCard(ctx, 'purse.pay');
  await ctx.you.act('kernel.pause', {});
  await ctx.you.act('errands.post', { to: 'ana@garden.test', text: 'Hello' });
  await ctx.copy(ctx, 'old');
  await ctx.you.act('yard.forget', { page: 'beans' });
  await ctx.copy(ctx, 'new');
  await ctx.host.stop();
  await ctx.restore('old', 'new');

  const restored = await ctx.start('restored.db');
  const holds = await restored.you.act('kernel.status', {});
  const cards = await restored.readQuestions();

  const fetched = await restored.you.act('kernel.activity', {
    about: { type: 'yard.page', id: 'beans' },
  });

  const found = await restored.you.act('threads.read', {
    thread: ctx.taskID,
    query: 'runner',
    include: ['others'],
  });

  expect({
    holds: holds.kind === 'done' ? holds.value.holds.map((hold) => hold.reason) : holds,
    cards: cards.map((card) => `${card.operation} ${card.reason.kind}`).toSorted(),
    fetched: fetched.kind === 'done' ? fetched.value.records.map((record) => record.account) : [],
    found: ctx.readTexts(found),
    posted: ctx.outside.posted,
  }).toStrictEqual({
    holds: ['kernel.paused', 'kernel.restored'],
    cards: ['errands.post unknown-send', 'purse.pay ruling'],

    // The page was forgotten after the old copy, whose data still held it.
    fetched: [null],
    found: ['runner beans'],
    posted: [],
  });
});

test('it opens a sandbox beside the other services, and destroys it when it closes', async () => {
  const ctx = await setupTest();
  const box = await ctx.openSandbox();

  const whileOpen = ctx.readSandboxes().length;

  await box.close();

  expect({ whileOpen, after: ctx.readSandboxes() }).toStrictEqual({ whileOpen: 1, after: [] });
});

test('it keeps a picture past a restart, passes it on when a bell rings, and forgets it alone', async () => {
  const ctx = await setupTest();

  // The bell is set, and nixie stops before it rings.
  ctx.outside.leaf = await ctx.tellWithPicture('home', 'what leaf is this?', PNG);

  await waitFor(async () => {
    const home = await ctx.readTranscript('home');

    expect(home.at(-1)).toBe('ok');
  });

  await ctx.host.stop();

  ctx.clock.advance(30 * 60_000);

  const again = await ctx.start();

  const task = await waitFor(async () => {
    const lines = await again.readTranscript('task');

    expect(lines.at(-1)).toBe('ok');

    return lines;
  });

  const seen = await again.readPicture('task', ctx.outside.leaf);

  await again.you.act('kernel.forget', {
    subject: { type: 'files.file', id: ctx.outside.leaf },
  });

  const after = await Promise.all(
    ['home', 'task'].map((threadID) => again.readPicture(threadID, ctx.outside.leaf)),
  );

  const home = await again.readTranscript('home');

  expect({
    home: home.filter((line) => line !== 'ok' && line !== ''),
    looked: task.find((line) => line.startsWith('shed.look')),
    painted: task.filter((line) => line.startsWith('shed.paint: {"kind":"done"')).length,
    seen: seen.kind,
    after: after.map((read) => read.kind),
  }).toStrictEqual({
    home: [
      'the user: what leaf is this?',
      expect.stringContaining('bells.set: {"kind":"done"'),
      'heard: the leaf has dried',
      'errands.tell: {"kind":"done","value":"accepted"}',
    ],
    looked: 'shed.look: {"kind":"done","value":{"name":"leaf.png","starts":"504e47"}}',
    painted: 1,
    seen: 'read',
    after: ['missing', 'missing'],
  });
});

test('it lets the assistant look up what nixie did in another thread, and why', async () => {
  const ctx = await setupTest();

  ctx.hearText();

  await ctx.waitForCard(ctx, 'purse.pay');
  await ctx.tell('home', 'what did you do?');

  const answer = await waitFor(async () => {
    const home = await ctx.readTranscript('home');

    const line = home.find((entry) => entry.startsWith('kernel.activity:'));

    invariant(line !== undefined, 'the assistant has not looked yet');

    return line;
  });

  expect(answer).toContain('"sentence":"Fetch beans"');
  expect(answer).toContain('{"type":"desk.session","id":"beans"}');
});

test('it refuses a payment over the limit of a rule, and asks nobody', async () => {
  const ctx = await setupTest();

  ctx.outside.total = 500;

  await ctx.you.act('rules.change', {
    kind: 'write',
    body: {
      name: 'no big payments',
      ruling: 'deny',
      effects: ['purse.pay'],
      impact: { price: { over: 100 } },
    },
  });

  ctx.hearText();

  const task = await waitFor(async () => {
    const lines = await ctx.readTranscript('task');

    expect(lines.some((line) => line.startsWith('purse.pay'))).toBe(true);

    return lines;
  });

  const questions = await ctx.readQuestions();

  expect(task.find((line) => line.startsWith('purse.pay'))).toContain('"kind":"denied"');
  expect({ questions, typed: ctx.browser.typed }).toStrictEqual({ questions: [], typed: [] });
});

test('it sends nothing to a host on a private network that the user never allowed', async () => {
  const ctx = await setupTest();

  ctx.allowed.delete('post.test');

  const sent = await ctx.you.act(
    'errands.post',
    { to: 'ana@garden.test', text: 'Beans are due' },
    { waitForOutcomeMs: 1000 },
  );

  expect(sent).toMatchObject({
    kind: 'sent',
    outcome: {
      kind: 'failed',
      reason: 'post.test resolves to 127.0.0.1, which nixie may not reach',
    },
  });

  expect(ctx.outside.posted).toStrictEqual([]);
});
