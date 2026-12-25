import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it lists the sessions at work on your machines, and says which nixie follows', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.addSession({ sessionID: 'shed', name: 'Paint the shed', target: 'attic/default' });
  ctx.outside.addSession({ sessionID: 'cellar', name: 'Dry the cellar', target: 'cellar/default' });
  ctx.outside.addSession({ sessionID: 'old', name: 'Mow the lawn', state: 'ended' });

  const first = await ctx.readAs('home', 'coding.find-sessions', {});
  const second = await ctx.readAs('home', 'coding.find-sessions', {});

  expect({ first, isSame: Bun.deepEquals(first, second) }).toMatchObject({
    first: {
      sessions: [
        { codingID, isFollowed: true, followedBy: 'home' },
        { name: 'Paint the shed', target: 'attic/default', isFollowed: false, followedBy: null },
      ],
    },
    isSame: true,
  });
});
