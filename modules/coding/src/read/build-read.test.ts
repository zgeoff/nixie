import { expect, test } from 'bun:test';
import { z } from 'zod';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it reads the state, the question and the end of the last reply', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.changeSession('session-1', {
    state: 'waiting',
    question: 'Oak or pine?',
    lastReply: `${'a'.repeat(10)}${'b'.repeat(2000)}`,
  });

  const read = await ctx.readAs('home', 'coding.read', { codingID });

  expect(read).toStrictEqual({
    kind: 'session',
    state: 'waiting',
    question: 'Oak or pine?',
    lastReply: { text: 'b'.repeat(2000), isCut: true },
  });
});

test('it adds the first prompt and the newest turns when asked', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.changeSession('session-1', {
    turns: [
      { user: 'One', assistant: 'First', tools: [] },
      { user: 'Two', assistant: 'Second', tools: ['hammer'] },
    ],
  });

  const read = await ctx.readAs('home', 'coding.read', { codingID, prompt: true, turns: 1 });

  expect(read).toMatchObject({
    prompt: { text: 'Make the gate close.', isCut: false },
    turns: { turns: [{ user: 'Two', assistant: 'Second', tools: ['hammer'] }], isCut: false },
  });
});

test('it reads the saved notes of an ended session while the service is silent', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.say('session-1', { kind: 'note', label: 'progress', text: 'The hinge is on.' });
  ctx.outside.say('session-1', { kind: 'note', label: 'decision', text: 'Oak it is.' });
  ctx.outside.changeSession('session-1', { state: 'ended' });

  await ctx.runWorker('coding.follow');

  ctx.outside.setFailure('read', { kind: 'unknown', reason: 'no answer came' });

  const read = await ctx.readAs('home', 'coding.read', { codingID, notes: {} });

  expect(read).toMatchObject({
    kind: 'notes',
    notes: [
      { label: 'decision', text: 'Oak it is.' },
      { label: 'progress', text: 'The hinge is on.' },
    ],
    next: null,
  });
});

test('it gives a long note in numbered parts', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.say('session-1', {
    kind: 'note',
    label: 'progress',
    text: `${'a'.repeat(8000)}rest`,
  });

  await ctx.runWorker('coding.follow');

  const first = await ctx.readAs('home', 'coding.read', { codingID, notes: {} });

  const second = await ctx.readAs('home', 'coding.read', {
    codingID,
    notes: { before: z.object({ next: z.string() }).parse(first).next },
  });

  expect({ first, second }).toMatchObject({
    first: { notes: [{ part: 1 }], next: expect.any(String) },
    second: { notes: [{ part: 2, text: 'rest' }], next: null },
  });
});

test('it says that a start is still out', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.setFailure('start', { kind: 'unknown', reason: 'no answer came' });

  await ctx.sendAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  const codingID = await ctx.readSessionID('Fix the gate');
  const read = await ctx.readAs('home', 'coding.read', { codingID });

  expect(read).toMatchObject({ kind: 'not-begun' });
});
