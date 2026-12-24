import { expect, test } from 'bun:test';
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
