import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest() {
  const host = await startComputerHost();

  // Takes the computer over from a page of the user, and hands it back.
  const takeOverAndHandBack = async () => {
    const page = await host.openPage();
    const taken = await host.user.act('computer.take-over', { connectionID: page.connectionID });
    const handed = await host.user.act('computer.hand-back', { connectionID: page.connectionID });

    return [taken.kind, handed.kind];
  };

  const readEachTold = async () => ({
    conversation: await host.readTold('conversation'),
    allotment: await host.readTold('allotment'),
  });

  return { ...host, takeOverAndHandBack, readEachTold };
}

test('it tells a take-over and a hand-back to the thread that used the computer last', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('computer.run', { command: 'ls' });
  await ctx.allotment.act('computer.run', { command: 'ls' });
  await ctx.takeOverAndHandBack();

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({
    conversation: [],
    allotment: ['computer.takenOver', 'computer.handedBack'],
  });
});

test('it tells the thread that used the computer last with a look at its screen', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('computer.run', { command: 'ls' });
  await ctx.allotment.act('computer.screenshot', {});
  await ctx.takeOverAndHandBack();

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({
    conversation: [],
    allotment: ['computer.takenOver', 'computer.handedBack'],
  });
});

test('it passes over a newer use that no thread made', async () => {
  const ctx = await setupTest();

  await ctx.allotment.act('computer.run', { command: 'ls' });
  await ctx.elsewhere.act('computer.run', { command: 'ls' });
  await ctx.takeOverAndHandBack();

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({
    conversation: [],
    allotment: ['computer.takenOver', 'computer.handedBack'],
  });
});

test('it tells the take-over that answers an ask to the thread that asked', async () => {
  const ctx = await setupTest();

  await ctx.allotment.act('computer.hand-over', { reason: 'A code' });
  await ctx.assistant.act('computer.run', { command: 'ls' });
  await ctx.takeOverAndHandBack();

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({
    conversation: [],
    allotment: ['computer.takenOver', 'computer.handedBack'],
  });
});

test('it tells nobody of the take-over that answers an ask from no thread, and ends the ask', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('computer.run', { command: 'ls' });

  const asked = await ctx.elsewhere.act('computer.hand-over', { reason: 'A code' });
  const moved = await ctx.takeOverAndHandBack();
  const read = await ctx.user.act('computer.read', {});

  expect([asked.kind, ...moved]).toStrictEqual(['done', 'done', 'done']);
  expect(read).toMatchObject({ value: { ask: null } });

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({ conversation: [], allotment: [] });
});

test('it takes over and hands back a computer that no thread used, and tells nobody', async () => {
  const ctx = await setupTest();
  const moved = await ctx.takeOverAndHandBack();

  expect(moved).toStrictEqual(['done', 'done']);

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({ conversation: [], allotment: [] });
});

test('it takes over, hands back and shows a computer whose last thread has ended, and tells nobody', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('computer.run', { command: 'ls' });
  await ctx.allotment.act('computer.run', { command: 'ls' });
  await ctx.finishThread('allotment');

  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');

  const taken = await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
  const handed = await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  page.close();
  ctx.clock.advance(2000);

  await ctx.runWorker('computer.tell-watching');

  expect([taken.kind, handed.kind]).toStrictEqual(['done', 'done']);

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({ conversation: [], allotment: [] });
});

test('it tells that nobody watches to the thread that heard of the start, whoever used the computer since', async () => {
  const ctx = await setupTest();

  await ctx.allotment.act('computer.run', { command: 'ls' });

  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');
  await ctx.assistant.act('computer.run', { command: 'ls' });

  page.close();

  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({
    conversation: [],
    allotment: ['computer.watched', 'computer.watched'],
  });
});

test('it sends no late message to a thread that first uses the computer while you watch', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.runWorker('computer.tell-watching');
  await ctx.allotment.act('computer.run', { command: 'ls' });
  await ctx.runWorker('computer.tell-watching');

  page.close();

  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({ conversation: [], allotment: [] });
});

test('it tells that you watch to the thread whose ask stands', async () => {
  const ctx = await setupTest();

  await ctx.allotment.act('computer.hand-over', { reason: 'A code' });
  await ctx.assistant.act('computer.run', { command: 'ls' });
  await ctx.openPage();
  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({
    conversation: [],
    allotment: ['computer.watched'],
  });
});

test('it tells nobody that you watch when a thread first uses the computer before nixie tells of it', async () => {
  const ctx = await setupTest();

  await ctx.openPage();
  await ctx.allotment.act('computer.run', { command: 'ls' });
  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({ conversation: [], allotment: [] });
});

test('it tells that you watch to the thread that used the computer last when the page opened', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('computer.run', { command: 'ls' });
  await ctx.openPage();
  await ctx.allotment.act('computer.run', { command: 'ls' });
  await ctx.runWorker('computer.tell-watching');

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({ conversation: ['computer.watched'], allotment: [] });
});

test('it tells the take-over to the thread that used the computer last once an ask has lapsed, and the asker that it lapsed', async () => {
  const ctx = await setupTest();

  await ctx.allotment.act('computer.hand-over', { reason: 'A code' });
  await ctx.assistant.act('computer.run', { command: 'ls' });

  ctx.clock.advance(60 * 60_000);

  await ctx.takeOverAndHandBack();
  await ctx.runWorker('computer.stay-awake');

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({
    conversation: ['computer.takenOver', 'computer.handedBack'],
    allotment: ['computer.askLapsed'],
  });
});
