import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it says that nixie cannot tell whether a session started once you drop its start', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.setFailure('start', { kind: 'unknown', reason: 'no answer came' });

  await ctx.sendAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  const codingID = await ctx.readSessionID('Fix the gate');

  await ctx.advance(120_000);
  await ctx.advance(480_000);
  await ctx.answerQuestion('coding.start', 'drop');
  await ctx.advance(0);
  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');
  const page = await ctx.readAs(null, 'coding.open', { codingID });

  expect({ heard, page }).toMatchObject({
    heard: [{ value: { codingID, what: 'lost', text: null }, isWaking: true }],
    page: { state: 'lost' },
  });
});
