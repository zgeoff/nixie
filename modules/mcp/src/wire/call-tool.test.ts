import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { buildServerLine } from '../test-utils/build-server-line.ts';
import { callTool } from './call-tool.ts';

function setupTest(reply: Response | JsonObject) {
  const server = buildServerLine([reply]);

  return {
    call: () =>
      callTool(server.line, {
        tool: 'dig',
        input: {},
        protocol: 'current',
        data: null,
        textChars: 1000,
        signal: new AbortController().signal,
      }),
  };
}

test('it returns what the tool answers', async () => {
  const ctx = setupTest({ result: { content: [{ type: 'text', text: 'Dug.' }] } });

  const reply = await ctx.call();

  expect(reply).toStrictEqual({
    kind: 'done',
    text: 'Dug.',
    pictures: [],
    leftOut: 0,
    isBlank: false,
  });
});

test.each([
  [
    'an error of the tool',
    { result: { isError: true, content: [{ type: 'text', text: 'Too wet.' }] } },
  ],
  ['an error of the protocol', { error: { code: -32_602, message: 'Too wet.' } }],
  [
    'an error of the protocol with a status of its own',
    Response.json({ error: { code: -32_602, message: 'Too wet.' } }, { status: 400 }),
  ],
])(
  'it refuses %s in the words of the server, as one that may have changed something',
  async (_name, reply) => {
    const ctx = setupTest(reply);

    await expect(ctx.call()).rejects.toMatchObject({
      name: 'SendRefusedError',
      message: 'The server answered: Too wet.',
      changed: 'unknown',
    });
  },
);

test('it refuses a call that the server asks a question about', async () => {
  const ctx = setupTest({ result: { resultType: 'input_required' } });

  await expect(ctx.call()).rejects.toMatchObject({
    name: 'SendRefusedError',
    changed: 'unknown',
  });
});

test.each([
  ['a wrong key', new Response('no', { status: 401 })],
  [
    'another address',
    new Response(null, { status: 307, headers: { location: 'https://b.example' } }),
  ],
  ['a request that it does not take', new Response('no', { status: 400 })],
])('it refuses %s, and says that something may have changed', async (_name, response) => {
  const ctx = setupTest(response);

  await expect(ctx.call()).rejects.toMatchObject({
    name: 'SendRefusedError',
    changed: 'unknown',
  });
});

test.each([
  ['a server that broke', new Response('no', { status: 502 })],
  [
    'a reply that nixie cannot read',
    new Response('done', { headers: { 'content-type': 'text/plain' } }),
  ],
  ['a result that is none', { result: { content: 'Dug.' } }],
])('it leaves open what became of a call after %s', async (_name, response) => {
  const ctx = setupTest(response);

  await expect(ctx.call()).rejects.not.toMatchObject({ name: 'SendRefusedError' });
});
