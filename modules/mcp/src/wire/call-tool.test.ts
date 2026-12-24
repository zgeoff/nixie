import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { buildServerLine } from '../test-utils/build-server-line.ts';
import { callTool } from './call-tool.ts';

function setupTest(reply: Response | JsonObject) {
  const server = buildServerLine([reply]);

  return {
    call: () =>
      callTool(server.line, { tool: 'dig', input: {}, signal: new AbortController().signal }),
  };
}

test('it joins the texts of a result, and counts the parts that it leaves out', async () => {
  const ctx = setupTest({
    result: {
      content: [
        { type: 'text', text: 'Dug.' },
        { type: 'image', data: 'AAAA', mimeType: 'image/png' },
        { type: 'text', text: 'Raked.' },
      ],
    },
  });

  const text = await ctx.call();

  expect(text).toBe('Dug.\n\nRaked.\n\n[left out 1 parts of the reply that are not text]');
});

test('it gives data as text when the server sends no text', async () => {
  const ctx = setupTest({ result: { content: [], structuredContent: { depth: 20 } } });

  const text = await ctx.call();

  expect(text).toBe('{"depth":20}');
});

test('it cuts a text at 100,000 characters and says so', async () => {
  const ctx = setupTest({ result: { content: [{ type: 'text', text: 'a'.repeat(100_001) }] } });

  const text = await ctx.call();

  expect(text).toBe(`${'a'.repeat(100_000)}\n\n[cut at 100000 characters]`);
});

test.each([
  [
    'an error of the tool',
    { result: { isError: true, content: [{ type: 'text', text: 'Too wet.' }] } },
  ],
  ['an error of the protocol', { error: { code: -32_602, message: 'Too wet.' } }],
])(
  'it refuses %s in the words of the server, as one that may have changed something',
  async (_name, reply) => {
    const ctx = setupTest(reply);

    await expect(ctx.call()).rejects.toMatchObject({
      name: 'SendRefusedError',
      message: 'The server answered: Too wet.',
      mayHaveChanged: true,
    });
  },
);

test('it refuses a call that the server asks a question about', async () => {
  const ctx = setupTest({ result: { resultType: 'input_required' } });

  await expect(ctx.call()).rejects.toMatchObject({
    name: 'SendRefusedError',
    mayHaveChanged: true,
  });
});

test.each([
  ['a wrong key', new Response('no', { status: 401 }), false],
  [
    'another address',
    new Response(null, { status: 307, headers: { location: 'https://b.example' } }),
    true,
  ],
  ['a request that it does not take', new Response('no', { status: 400 }), true],
])('it refuses %s, and says whether something may have changed', async (_name, response, may) => {
  const ctx = setupTest(response);

  await expect(ctx.call()).rejects.toMatchObject({ name: 'SendRefusedError', mayHaveChanged: may });
});

test.each([
  ['a server that broke', new Response('no', { status: 502 })],
  [
    'a reply that nixie cannot read',
    new Response('done', { headers: { 'content-type': 'text/plain' } }),
  ],
])('it leaves open what became of a call after %s', async (_name, response) => {
  const ctx = setupTest(response);

  await expect(ctx.call()).rejects.not.toMatchObject({ name: 'SendRefusedError' });
});
