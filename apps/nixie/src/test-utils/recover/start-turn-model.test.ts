import { expect, test } from 'bun:test';
import { createTempDir } from '@zgeoff/testing/fs';
import { startTurnModel } from './start-turn-model.ts';

async function setupTest() {
  const model = await startTurnModel(
    createTempDir('turn-model').path,
    { name: 'garden_water', input: { bed: 'ferns' } },
    'The ferns are watered.',
  );

  return {
    model,
    ask: async (block: Readonly<Record<string, unknown>>, signal?: AbortSignal) => {
      const response = await fetch(`${model.url}/v1/messages`, {
        method: 'POST',
        body: JSON.stringify({ messages: [{ role: 'user', content: [block] }] }),
        signal: signal ?? null,
      });

      return response.text();
    },
  };
}

test('it calls the tool until a request holds a result, then gives the last answer', async () => {
  const ctx = await setupTest();
  const first = await ctx.ask({ type: 'text', text: 'Water the ferns.' });
  const again = await ctx.ask({ type: 'text', text: 'tool_result' });

  const last = await ctx.ask({
    type: 'tool_result',
    tool_use_id: 'toolu_1',
    content: 'watered',
  });

  expect(first).toInclude('garden_water');
  expect(again).toBe(first);
  expect(last).toInclude('The ferns are watered.');
  expect(ctx.model.requests).toHaveLength(3);
});

test('it gives the last answer at once to a request without the words it calls for', async () => {
  const model = await startTurnModel(
    createTempDir('turn-model').path,
    { name: 'garden_water', input: { bed: 'ferns' } },
    'The ferns are watered.',
    { callsFor: 'Water the ferns.' },
  );

  const texts = await Promise.all(
    ['Water the ferns.', 'Good morning.'].map(async (text) => {
      const response = await fetch(`${model.url}/v1/messages`, {
        method: 'POST',
        body: JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'text', text }] }] }),
      });

      return response.text();
    }),
  );

  expect(texts.map((text) => text.includes('garden_water'))).toStrictEqual([true, false]);
});

test('it leaves one request for the last answer open, and answers the next', async () => {
  const ctx = await setupTest();

  const asked = ctx.model.holdLastAnswer();
  const result = { type: 'tool_result', tool_use_id: 'toolu_1', content: 'watered' };

  // an answer within this time settles the request before its signal can
  const held = Promise.allSettled([ctx.ask(result, AbortSignal.timeout(250))]);

  await asked.arrived;

  const next = await ctx.ask(result);
  const [first] = await held;

  expect(next).toInclude('The ferns are watered.');
  expect(first).toMatchObject({ status: 'rejected', reason: { name: 'TimeoutError' } });
});

test.each([
  { method: 'GET', path: '/v1/messages' },
  { method: 'POST', path: '/v1/models' },
])('it refuses $method $path and names it', async (row) => {
  const ctx = await setupTest();
  const response = await fetch(`${ctx.model.url}${row.path}`, { method: row.method });
  const text = await response.text();

  expect({ status: response.status, text }).toStrictEqual({
    status: 404,
    text: `the turn model answers only POST /v1/messages, and got ${row.method} ${row.path}`,
  });
});

test('it searches for a tool that the request does not hold, and calls it once the search has answered', async () => {
  const ctx = await setupTest();

  const ask = async (block: Readonly<Record<string, unknown>>) => {
    const response = await fetch(`${ctx.model.url}/v1/messages`, {
      method: 'POST',
      body: JSON.stringify({
        tools: [{ name: 'tool_search' }],
        messages: [{ role: 'user', content: [block] }],
      }),
    });

    return response.text();
  };

  const first = await ask({ type: 'text', text: 'Water the ferns.' });

  const next = await ask({
    type: 'tool_result',
    tool_use_id: 'toolu_search',
    content: 'Loaded, best match first: garden_water.',
  });

  expect([first, next].map((text) => text.includes('"name":"tool_search"'))).toStrictEqual([
    true,
    false,
  ]);
});
