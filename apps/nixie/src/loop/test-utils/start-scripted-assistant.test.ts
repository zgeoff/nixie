import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startScriptedAssistant } from './start-scripted-assistant.ts';

test('it gives the model a message you sent during the turn in its next request, after the tool result', async () => {
  const gate = Promise.withResolvers<void>();

  const ctx = await startScriptedAssistant([
    { gate: gate.promise, calls: [{ name: 'time_now', input: {} }] },
    { text: 'Two sugars, noted.' },
  ]);

  await ctx.post('What time is it?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await ctx.post('And two sugars, please.');

  gate.resolve();

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  expect(ctx.requests[1]?.messages.map((message) => message.role)).toStrictEqual([
    'user',
    'assistant',
    'result',
    'user',
  ]);

  expect(ctx.readRequestTexts(1).at(-1)).toContain('And two sugars, please.');
});

test('it keeps a task you interrupt waiting, and goes on with its next message', async () => {
  const gate = Promise.withResolvers<void>();

  const ctx = await startScriptedAssistant([
    { text: 'Counting', gate: gate.promise },
    { text: 'Forty beans.' },
    { text: 'The count came back.' },
  ]);

  const taskID = await ctx.startTask('Count the beans');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  const interrupted = await ctx.you.act('agent.interrupt', { threadID: `tasks/${taskID}` });

  expect(interrupted).toMatchObject({ kind: 'done', value: { kind: 'interrupted' } });

  await waitFor(async () => {
    const entries = await ctx.readTranscript(`tasks/${taskID}`);

    expect(entries).toContain('turn-ended');
  });

  const read = await ctx.readTaskStates();

  expect(read).toStrictEqual(['running']);

  await ctx.you.act('tasks.message', { to: taskID, text: 'Only the red ones.' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  expect(ctx.readRequestTexts(1).at(-1)).toContain('Only the red ones.');

  const last = await ctx.readTaskStates();

  expect(last).toStrictEqual(['done']);
});

test('it holds a task at its turn limit, and goes on once you raise it', async () => {
  const ctx = await startScriptedAssistant([
    { calls: [{ name: 'time_now', input: {} }] },
    { text: 'The task paused.' },
    { text: 'Forty beans.', when: (request) => request.system.includes('Count the beans') },
    { text: 'The count came back.' },
  ]);

  const taskID = await ctx.startTask('Count the beans', { turns: 1 });

  await waitFor(async () => {
    const read = await ctx.readTaskStates();

    expect(read).toStrictEqual(['limited']);
  });

  const holds = await ctx.readHolds();

  expect(holds).toStrictEqual(['tasks.limit']);

  await ctx.you.act('tasks.raise-limits', { taskID, turns: 5 });

  await waitFor(async () => {
    const read = await ctx.readTaskStates();

    expect(read).toStrictEqual(['done']);
  });
});

test('it opens a new transcript after a compaction, with the summary, and reads on from there', async () => {
  const usage = {
    inputTokens: 170_000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 10,
  };

  const ctx = await startScriptedAssistant([
    { text: 'Noted.', usage },
    { text: 'You plant beans in March.' },
    { text: 'In March.' },
  ]);

  await ctx.post('I plant beans in March.');

  await waitFor(async () => {
    const read = await ctx.readTexts();

    expect(read).toHaveLength(2);
  });

  await ctx.post('When do I plant them?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const texts = ctx.readRequestTexts(2);

  expect(texts[0]).toContain('You plant beans in March.');
  expect(texts.at(-1)).toContain('When do I plant them?');
});

test('it leaves a forgotten message out of the next request, and keeps the rest of the conversation', async () => {
  const ctx = await startScriptedAssistant([
    { text: 'Noted.' },
    { text: 'Noted too.' },
    { text: 'Beans.' },
  ]);

  await ctx.post('My door code is 4417.');

  await waitFor(async () => {
    const read = await ctx.readTexts();

    expect(read).toHaveLength(2);
  });

  await ctx.post('I plant beans.');

  await waitFor(async () => {
    const read = await ctx.readTexts();

    expect(read).toHaveLength(4);
  });

  await ctx.forget('My door code is 4417.');
  await ctx.post('What do I plant?');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(3);
  });

  const sent = JSON.stringify(ctx.requests[2]?.messages);

  expect({
    hasCode: sent.includes('4417'),
    hasBeans: sent.includes('I plant beans.'),
    hasReply: sent.includes('Noted too.'),
  }).toStrictEqual({ hasCode: false, hasBeans: true, hasReply: true });
});
