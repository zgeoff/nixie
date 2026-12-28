import { expect, test } from 'bun:test';
import { z } from 'zod';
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
  const work = await ctx.readWork();

  expect({ heard, page, work }).toMatchObject({
    heard: [{ value: { codingID, what: 'lost', text: null }, isWaking: true }],
    page: { state: 'lost' },
    work: [{ state: 'Out of reach', standing: 'unsure' }],
  });
});

test('it binds a running session when its start action was forgotten before the reply', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const reply = ctx.outside.holdNextReply('start');

  const sent = await ctx.sendAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  await reply.reached;

  const codingID = await ctx.readSessionID('Fix the gate');

  const actionID = z.object({ actionID: z.string() }).parse(sent).actionID;

  await ctx.readAs(null, 'kernel.forget', {
    subject: { type: 'kernel.action', id: actionID },
  });

  reply.release();

  await ctx.advance(0);

  const page = await ctx.readAs(null, 'coding.open', { codingID });

  expect(page).toMatchObject({ state: 'running' });
});

test('it says the same once you forget the action of a start that may have gone', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.setFailure('start', { kind: 'unknown', reason: 'no answer came' });

  const sent = await ctx.sendAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  const codingID = await ctx.readSessionID('Fix the gate');

  const actionID = z.object({ actionID: z.string() }).parse(sent).actionID;

  await ctx.readAs(null, 'kernel.forget', {
    subject: { type: 'kernel.action', id: actionID },
  });

  await ctx.advance(0);
  await ctx.runWorker('coding.let-go');

  const page = await ctx.readAs(null, 'coding.open', { codingID });

  expect(page).toMatchObject({ state: 'lost' });
});
