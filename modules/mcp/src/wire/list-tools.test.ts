import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { buildServerLine } from '../test-utils/build-server-line.ts';
import { listTools } from './list-tools.ts';

test('it reads each page of a listing', async () => {
  const server = buildServerLine([
    { result: { tools: [{ name: 'dig', inputSchema: { type: 'object' } }], nextCursor: 'p2' } },
    { result: { tools: [{ name: 'rake', inputSchema: { type: 'object' } }] } },
  ]);

  const listed = await listTools(server.line, 'orchard', new AbortController().signal);

  expect({ names: listed.tools.map((tool) => tool.name), sent: server.sent }).toStrictEqual({
    names: ['dig', 'rake'],
    sent: [
      expect.objectContaining({ params: { _meta: expect.any(Object) } }),
      expect.objectContaining({ params: { cursor: 'p2', _meta: expect.any(Object) } }),
    ],
  });
});

test('it leaves out a tool whose form is thousands of steps deep, and keeps the rest', async () => {
  const deep = Array.from({ length: 4000 }).reduce<JsonObject>((inner) => ({ allOf: [inner] }), {});

  const tools = [
    { name: 'dig', inputSchema: { type: 'object' } },
    { name: 'rake', inputSchema: deep },
  ];

  const server = buildServerLine([{ result: { tools } }]);

  const listed = await listTools(server.line, 'orchard', new AbortController().signal);

  expect([
    listed.tools.map((tool) => tool.name),
    listed.leftOut.map((tool) => tool.name),
  ]).toStrictEqual([['dig'], ['rake']]);
});

test('it gives each page of an older session a request ID of its own', async () => {
  const server = buildServerLine([
    new Response('no', { status: 400 }),
    { result: { protocolVersion: '2025-06-18' } },
    new Response(null, { status: 202 }),
    { result: { tools: [], nextCursor: 'p2' } },
    { result: { tools: [], nextCursor: 'p3' } },
    { result: { tools: [] } },
  ]);

  await listTools(server.line, 'orchard', new AbortController().signal);

  expect(server.sent.slice(1)).toStrictEqual([
    expect.objectContaining({ id: 1, method: 'initialize' }),
    expect.objectContaining({ method: 'notifications/initialized' }),
    expect.objectContaining({ id: 2, params: {} }),
    expect.objectContaining({ id: 3, params: { cursor: 'p2' } }),
    expect.objectContaining({ id: 4, params: { cursor: 'p3' } }),
  ]);
});

test('it gives up on a listing of more than 20 pages', async () => {
  const pages = Array.from({ length: 21 }, () => ({ result: { tools: [], nextCursor: 'next' } }));
  const server = buildServerLine(pages);
  const listing = listTools(server.line, 'orchard', new AbortController().signal);

  await expect(listing).rejects.toThrow('more than 20 pages');

  expect(server.sent).toHaveLength(20);
});

test('it fails with no word of the server, because the person who runs nixie reads the error', async () => {
  const server = buildServerLine([{ error: { code: -32_020, message: 'thistle' } }]);

  await expect(listTools(server.line, 'orchard', new AbortController().signal)).rejects.toThrow(
    'the server answered the listing with an error',
  );
});

test('it takes no tools from an answer that asks for more first', async () => {
  const server = buildServerLine([{ result: { resultType: 'input_required', tools: [] } }]);

  await expect(listTools(server.line, 'orchard', new AbortController().signal)).rejects.toThrow(
    "a listing that nixie can't read",
  );
});
