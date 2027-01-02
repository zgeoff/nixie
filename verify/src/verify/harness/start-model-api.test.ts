import { expect, onTestFinished, test } from 'bun:test';
import { startModelAPI } from './start-model-api.ts';

function setupTest() {
  const asked: string[] = [];
  const refused: string[] = [];

  // the real model's API, which answers in gzip
  const real = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      '/v1/messages': async (request) => {
        asked.push(`${request.headers.get('authorization') ?? 'no key'}: ${await request.text()}`);

        return new Response(Bun.gzipSync('the plums are ripe'), {
          status: 201,
          headers: { 'content-encoding': 'gzip', 'x-request': 'plum' },
        });
      },
    },
  });

  onTestFinished(() => real.stop(true));

  const model = startModelAPI({
    model: 'real',
    port: 0,
    realURL: real.url.origin,
    onRefused: (reason) => {
      refused.push(reason);
    },
  });

  onTestFinished(model.stop);

  return {
    asked,
    refused,
    model,
    upstreamHost: real.url.host,
    stopReal: () => real.stop(true),
    ask: () =>
      fetch(`${model.url}/v1/messages`, {
        method: 'POST',
        headers: { authorization: 'Bearer placeholder' },
        body: '{"messages":[{"role":"user","content":"Are the plums ripe?"}]}',
      }),
  };
}

test('it keeps a request, and passes it without its key to the real model and the answer back', async () => {
  const ctx = setupTest();

  const answer = await ctx.ask();

  expect({
    status: answer.status,
    header: answer.headers.get('x-request'),
    text: await answer.text(),
    asked: ctx.asked,
    kept: ctx.model.requests,
  }).toStrictEqual({
    status: 201,
    header: 'plum',
    text: 'the plums are ripe',
    asked: ['no key: {"messages":[{"role":"user","content":"Are the plums ripe?"}]}'],
    kept: [{ messages: [{ role: 'user', content: 'Are the plums ripe?' }] }],
  });
});

test('it answers 502 when it cannot reach the real model', async () => {
  const ctx = setupTest();

  await ctx.stopReal();

  const answer = await ctx.ask();
  const body = await answer.json();

  expect({ status: answer.status, body }).toStrictEqual({
    status: 502,
    body: { type: 'error', error: { type: 'api_error', message: 'could not reach the model API' } },
  });
});

test('it forwards a double slash as part of the path', async () => {
  const ctx = setupTest();

  const modelOrigin = new URL(ctx.model.url).origin;

  const answer = await fetch(`${modelOrigin}//${ctx.upstreamHost}/v1/messages`, {
    method: 'POST',
    redirect: 'error',
  });

  expect({ status: answer.status, asked: ctx.asked }).toStrictEqual({ status: 404, asked: [] });
});

test('it answers from the script after a reset to the scripted model, and asks the real one nothing', async () => {
  const ctx = setupTest();

  ctx.model.reset('scripted');
  ctx.model.addReplies({ text: 'Pick them on Friday.' });

  const answer = await ctx.ask();
  const text = await answer.text();

  expect(text).toContain('Pick them on Friday.');
  expect(ctx.asked).toStrictEqual([]);
});

test('it writes the words of a reply before the call it makes', async () => {
  const ctx = setupTest();

  ctx.model.reset('scripted');

  ctx.model.addReplies({
    sayFirst: 'Let me look at the plums.',
    toolUse: { name: 'orchard_look', input: {} },
  });

  const answer = await ctx.ask();
  const text = await answer.text();

  expect(text.indexOf('orchard_look')).toBeGreaterThan(text.indexOf('Let me look at the plums.'));
  expect(text).toContain('Let me look at the plums.');
});

test('it never answers a request for the working line with the reply of a turn', async () => {
  const ctx = setupTest();

  ctx.model.reset('scripted');
  ctx.model.addReplies({ text: 'Pick them on Friday.' });

  const line = await fetch(`${ctx.model.url}/v1/messages`, {
    method: 'POST',
    body: '{"system":"Write one short status phrase for a spinner."}',
  });

  const turn = await ctx.ask();
  const text = await turn.text();

  expect(line.status).toBe(400);
  expect(text).toContain('Pick them on Friday.');
});

test('it refuses each request as overloaded while it is down, and keeps the reply that waits', async () => {
  const ctx = setupTest();

  ctx.model.reset('scripted');
  ctx.model.addReplies({ text: 'Pick them on Friday.' });
  ctx.model.setDown(true);

  const refused = await ctx.ask();
  const refusal = await refused.json();

  ctx.model.setDown(false);

  const answer = await ctx.ask();
  const text = await answer.text();

  expect({ status: refused.status, refusal }).toStrictEqual({
    status: 529,
    refusal: { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } },
  });

  expect(text).toContain('Pick them on Friday.');
});

test('it forgets the requests and the waiting replies at a reset', async () => {
  const ctx = setupTest();

  ctx.model.reset('scripted');
  ctx.model.addReplies({ text: 'Pick them on Friday.' }, { text: 'Never sent.' });

  await ctx.ask();

  ctx.model.reset('scripted');

  const answer = await ctx.ask();

  expect({
    status: answer.status,
    kept: ctx.model.requests.length,
    refused: ctx.refused,
  }).toStrictEqual({
    status: 400,
    kept: 1,
    refused: ['the scripted model has no reply left'],
  });
});
