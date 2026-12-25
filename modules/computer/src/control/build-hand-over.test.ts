import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it shows the reason to the user until it lapses', async () => {
  const ctx = await startComputerHost();
  const asked = await ctx.assistant.act('computer.hand-over', { reason: 'The shop wants a code' });
  const read = await ctx.user.act('computer.read', {});

  expect(asked).toMatchObject({ kind: 'done', value: { lapsesAtMs: ctx.clock.now() + 3_600_000 } });

  expect(read).toMatchObject({
    kind: 'done',
    value: { hold: null, ask: { reason: 'The shop wants a code', askedAtMs: ctx.clock.now() } },
  });
});

test('it refuses a second ask while one stands', async () => {
  const ctx = await startComputerHost();

  await ctx.assistant.act('computer.hand-over', { reason: 'A code' });

  const again = await ctx.assistant.act('computer.hand-over', { reason: 'Another code' });

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'already-asked' } });
});

test('it ends as the user takes over', async () => {
  const ctx = await startComputerHost();

  await ctx.assistant.act('computer.hand-over', { reason: 'A code' });

  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  const read = await ctx.user.act('computer.read', {});

  expect(read).toMatchObject({ value: { hold: { sinceMs: ctx.clock.now() }, ask: null } });
});

test('it ends as the assistant withdraws it', async () => {
  const ctx = await startComputerHost();

  await ctx.assistant.act('computer.hand-over', { reason: 'A code' });

  const withdrawn = await ctx.assistant.act('computer.cancel-hand-over', {});
  const read = await ctx.user.act('computer.read', {});

  expect(withdrawn.kind).toBe('done');
  expect(read).toMatchObject({ value: { ask: null } });
});

test('it lets the assistant ask again once it withdrew the first ask', async () => {
  const ctx = await startComputerHost();

  await ctx.assistant.act('computer.hand-over', { reason: 'A code' });
  await ctx.assistant.act('computer.cancel-hand-over', {});

  const again = await ctx.assistant.act('computer.hand-over', { reason: 'Another code' });

  expect(again.kind).toBe('done');
});

test('it refuses an ask while you hold the computer already', async () => {
  const ctx = await startComputerHost();
  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  const asked = await ctx.assistant.act('computer.hand-over', { reason: 'A code' });

  expect(asked).toMatchObject({ kind: 'refused', refusal: { kind: 'held' } });
});

test('it refuses an ask with no reason', async () => {
  const ctx = await startComputerHost();
  const asked = await ctx.assistant.act('computer.hand-over', { reason: '' });

  expect(asked.kind).toBe('invalid');
});

test('it refuses to withdraw an ask when none stands', async () => {
  const ctx = await startComputerHost();
  const withdrawn = await ctx.assistant.act('computer.cancel-hand-over', {});

  expect(withdrawn).toMatchObject({ kind: 'refused', refusal: { kind: 'not-asked' } });
});

test('it tells the assistant once it lapsed', async () => {
  const ctx = await startComputerHost();

  await ctx.assistant.act('computer.hand-over', { reason: 'A code' });

  ctx.clock.advance(3_600_000);

  await ctx.runWorker('computer.stay-awake');

  const heard = await ctx.readHeard();

  expect(heard).toMatchObject([
    { type: 'computer.askLapsed', value: { minutes: 60 }, wakes: true },
  ]);
});
