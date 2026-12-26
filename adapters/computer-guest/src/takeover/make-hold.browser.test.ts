import { expect, test } from 'bun:test';
import { startTestDesk } from '../test-utils/start-test-desk.ts';

test('it keeps the sites noted so far when another page goes on with a take-over', async () => {
  const ctx = await startTestDesk({
    '/': '<title>Seeds</title><h1>Seeds</h1>',
    '/tools': '<title>Tools</title><h1>Tools</h1>',
  });

  const other = `https://shed.example:${String(ctx.site.port)}`;

  await ctx.open('/');
  await ctx.ask({ kind: 'take-over', isGoingOn: false });
  await ctx.listPages()[0]?.goto(`${other}/tools`);
  await ctx.ask({ kind: 'take-over', isGoingOn: true });

  const reply = await ctx.ask({ kind: 'hand-back' });

  expect(reply).toMatchObject({ kind: 'handed-back', origins: [ctx.shop, other] });
});

test('it starts a new list of sites for a new take-over when the one before had no hand-back', async () => {
  const ctx = await startTestDesk({
    '/': '<title>Seeds</title><h1>Seeds</h1>',
    '/tools': '<title>Tools</title><h1>Tools</h1>',
  });

  const other = `https://shed.example:${String(ctx.site.port)}`;

  await ctx.open('/');
  await ctx.ask({ kind: 'take-over', isGoingOn: false });
  await ctx.listPages()[0]?.goto(`${other}/tools`);
  await ctx.ask({ kind: 'take-over', isGoingOn: false });

  const reply = await ctx.ask({ kind: 'hand-back' });

  expect(reply).toMatchObject({ kind: 'handed-back', origins: [other] });
});

test('it starts a new list of sites for the take-over after a hand-back', async () => {
  const ctx = await startTestDesk({
    '/': '<title>Seeds</title><h1>Seeds</h1>',
    '/tools': '<title>Tools</title><h1>Tools</h1>',
  });

  const other = `https://shed.example:${String(ctx.site.port)}`;

  await ctx.open('/');
  await ctx.ask({ kind: 'take-over', isGoingOn: false });
  await ctx.listPages()[0]?.goto(`${other}/tools`);
  await ctx.ask({ kind: 'hand-back' });
  await ctx.ask({ kind: 'take-over', isGoingOn: false });

  const reply = await ctx.ask({ kind: 'hand-back' });

  expect(reply).toMatchObject({ kind: 'handed-back', origins: [other] });
});
