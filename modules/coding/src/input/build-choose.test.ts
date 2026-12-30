import { expect, test } from 'bun:test';
import { z } from 'zod';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it reads a waiting menu under a rule that asks before a press', async () => {
  const ctx = await startCodingHost({ askOnMenuChoice: true });

  await ctx.connect();

  const codingID = await ctx.start('home');

  const options = [{ number: 1, label: 'Check once', isTicked: null, isPicked: true }];

  ctx.outside.changeSession('session-1', {
    state: 'waiting',
    menu: { text: 'May I check the latch?', token: 'latch-1', options },
  });

  const result = await ctx.readAs('home', 'coding.choose', { codingID });

  expect(result).toStrictEqual({
    pressed: null,
    menu: { text: 'May I check the latch?', token: expect.any(String), options },
  });
});

test('it shows the saved menu text when a rule asks before a press', async () => {
  const ctx = await startCodingHost({ askOnMenuChoice: true });

  await ctx.connect();

  const codingID = await ctx.start('home', { name: 'Check the latch' });

  ctx.outside.changeSession('session-1', {
    menu: {
      text: 'May I check the latch?',
      token: 'latch-1',
      options: [{ number: 1, label: 'Check once', isTicked: null, isPicked: true }],
    },
  });

  const read = await ctx.readAs('home', 'coding.choose', { codingID });

  const result = z.object({ menu: z.object({ token: z.string() }) }).parse(read);

  await ctx.restart();

  await ctx.callAs('home', 'coding.choose', {
    codingID,
    menuToken: result.menu.token,
    option: 1,
    label: 'Check once',
  });

  const cards = await ctx.readAs(null, 'kernel.questions', { state: 'open' });

  expect(cards).toMatchObject([
    {
      operation: 'coding.choose',
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Pick Check once in the coding session Check the latch',
          fields: [
            { label: 'Menu', value: 'May I check the latch?' },
            { label: 'Contacts', value: 'https://coding.example' },
          ],
        },
      },
    },
  ]);
});

test.each([
  { args: { option: 1, label: 'Check once' }, pressed: '1' },
  { args: { isDismissed: true }, pressed: 'escape' },
])('it sends a menu answer and reports $pressed', async (row) => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.changeSession('session-1', {
    menu: {
      text: 'May I check the latch?',
      token: 'latch-1',
      options: [{ number: 1, label: 'Check once', isTicked: null, isPicked: true }],
    },
  });

  const read = await ctx.readAs('home', 'coding.choose', { codingID });

  const opened = z.object({ menu: z.object({ token: z.string() }) }).parse(read);

  const result = await ctx.readAs('home', 'coding.choose', {
    codingID,
    menuToken: opened.menu.token,
    ...row.args,
  });

  expect({ result, last: ctx.outside.calls.at(-1) }).toStrictEqual({
    result: { menu: null, pressed: row.pressed },
    last: { call: 'choose', sessionID: 'session-1', choice: { token: 'latch-1', ...row.args } },
  });
});

test('it neither repeats a press nor asks for a card when the gateway reply is lost', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.changeSession('session-1', {
    menu: {
      text: 'May I check the latch?',
      token: 'latch-1',
      options: [{ number: 1, label: 'Check once', isTicked: null, isPicked: true }],
    },
  });

  const read = await ctx.readAs('home', 'coding.choose', { codingID });

  const opened = z.object({ menu: z.object({ token: z.string() }) }).parse(read);

  ctx.outside.loseNextReply('choose');

  await ctx.sendAs('home', 'coding.choose', {
    codingID,
    menuToken: opened.menu.token,
    option: 1,
    label: 'Check once',
  });

  await ctx.advance(600_000);

  const cards = await ctx.readAs(null, 'kernel.questions', { state: 'open' });

  const count = ctx.outside.calls.filter((call) => call.call === 'choose').length;

  expect({ cards, count }).toStrictEqual({ cards: [], count: 1 });
});
