import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { startTalkHost } from '../test-utils/start-talk-host.ts';
import { startThreadHost } from '../test-utils/start-thread-host.ts';

test('it names no particular sender or feature in its source', () => {
  const sources = readdirSync(import.meta.dir, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
  );

  expect(sources).toContain('create-conversation.ts');

  // The time library names 2 of its fields schedule and scheduledFor, which name no sender.
  expect(sources.map((file) => readFileSync(join(import.meta.dir, file), 'utf8'))).toSatisfyAll(
    (text: string) =>
      !/reminder|(?!\bschedule: \{|\bscheduledFor\b)schedul|notebook|garden|task|\bv1\b/iu.test(
        text,
      ),
  );
});

test('it asks for a summary in the words that the distribution gives', async () => {
  const ctx = await startTalkHost({
    renderCompaction: (_wired, _threadID, summary) =>
      Promise.resolve(`Sum up the garden in ${String(summary.words)} words.`),
  });

  // Nearly the whole of the test model's window, so the next turn starts with a summary.
  ctx.script(
    {
      text: 'Hello.',
      usage: { inputTokens: 190_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'They said hi.' },
    { text: 'Hello again.' },
  );

  await ctx.post('Hi.');
  await ctx.settle();
  await ctx.post('Hi again.');
  await ctx.settle();

  expect(JSON.stringify(ctx.requests[1]?.messages.at(-1))).toMatch(
    /Sum up the garden in \d+ words\./u,
  );
});

test('it answers you in the main chat while checks of the assistant fill every other slot', async () => {
  const ctx = await startThreadHost();

  // Never released, so each check that starts keeps its slot.
  const held = Promise.withResolvers<void>();

  ctx.scriptCheck(...Array.from({ length: 4 }, () => ({ text: 'Counting.', gate: held.promise })));
  ctx.scriptMain({ text: 'Water them at six.' });

  for (const bed of ['north', 'south', 'east', 'west', 'far']) {
    await ctx.agentAt(CONVERSATION_THREAD_ID).act('conversation.create', {
      message: `Count the pears in the ${bed} bed.`,
      returnOn: 'none',
    });
  }

  await ctx.settle();

  const working = ctx.requests.length;

  await ctx.post('When do I water?');
  await ctx.settle();

  expect({ working, main: await ctx.readTexts() }).toStrictEqual({
    working: 4,
    main: ['When do I water?', 'Water them at six.'],
  });
});

test('it wakes the main chat once it sat idle, and no check that finished or waits for approval', async () => {
  const ctx = await startThreadHost({
    idleWake: { afterMs: 1000, renderText: () => 'It is quiet.' },
  });

  ctx.asking.add('yard.mail');

  ctx.scriptCheck(
    { text: 'Twelve pears.', when: (request) => JSON.stringify(request).includes('Count') },
    {
      toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }],
      when: (request) => JSON.stringify(request).includes('Mail'),
    },
    { text: 'I asked you.', when: (request) => JSON.stringify(request).includes('Mail') },
  );

  ctx.scriptMain({ text: 'Hello.' }, { text: 'Nothing new.' });

  await ctx.createThread('Count the pears.');
  await ctx.createThread('Mail Sam the list.');
  await ctx.post('Hi.');
  await ctx.settle();

  const before = ctx.requests.length;

  const threads = await ctx.readThreads();

  ctx.advanceClock(1000);

  await ctx.settle();

  expect({
    states: threads.map((thread) => thread.state).toSorted(),
    woken: ctx.requests.slice(before).map((request) => request.system.split('\n\n')[0]),
  }).toStrictEqual({
    states: ['finished', 'waiting'],
    woken: ['You are in the main.'],
  });
});
