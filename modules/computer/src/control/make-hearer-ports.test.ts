import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

// A computer where the allotment stands for the thread of a call, whose news the conversation takes
// once the call has ended.
async function setupTest() {
  const call = { hasEnded: false };
  const judged: string[] = [];

  const host = await startComputerHost({
    computer: {
      readNewsInbox: (_wired, threadID) => {
        const isOver = threadID === 'allotment' && call.hasEnded;
        const inboxID = isOver ? 'conversation' : threadID;

        return Promise.resolve(inboxID);
      },
      isSiteDenied: (_wired, site) => {
        judged.push(site.threadID);

        return Promise.resolve(false);
      },
    },
  });

  host.desktop.front = {
    kind: 'browser',
    tab: 't1',
    page: 2,
    address: 'https://seeds.example/',
    title: 'Seeds',
  };

  return {
    ...host,
    judged,

    endCall: async () => {
      call.hasEnded = true;

      await host.finishThread('allotment');
    },

    readEachTold: async () => ({
      conversation: await host.readTold('conversation'),
      allotment: await host.readTold('allotment'),
    }),
  };
}

test('it tells the take-over that answers the ask of a call that ended to the thread it came from', async () => {
  const ctx = await setupTest();

  await ctx.allotment.act('computer.hand-over', { reason: 'A code' });
  await ctx.endCall();

  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  const heard = await ctx.readEachTold();

  expect({ heard, judged: [...new Set(ctx.judged)] }).toStrictEqual({
    heard: { conversation: ['computer.takenOver', 'computer.handedBack'], allotment: [] },
    judged: ['conversation'],
  });
});

test('it tells the hand-back of a call that ended during the take-over to the thread it came from', async () => {
  const ctx = await setupTest();

  await ctx.allotment.act('computer.run', { command: 'ls' });

  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });
  await ctx.endCall();
  await ctx.user.act('computer.hand-back', { connectionID: page.connectionID });

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({
    conversation: ['computer.handedBack'],
    allotment: ['computer.takenOver'],
  });
});

test('it tells that the ask of a call that ended has lapsed to the thread it came from', async () => {
  const ctx = await setupTest();

  await ctx.allotment.act('computer.hand-over', { reason: 'A code' });
  await ctx.endCall();

  ctx.clock.advance(60 * 60_000);

  await ctx.runWorker('computer.stay-awake');

  const heard = await ctx.readEachTold();

  expect(heard).toStrictEqual({ conversation: ['computer.askLapsed'], allotment: [] });
});
