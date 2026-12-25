import { expect, test } from 'bun:test';
import { readToolArguments } from './read-tool-arguments.ts';

test('it reads the arguments of a call, and leaves the body to whoever answers', async () => {
  const body = '{"method":"tools/call","params":{"name":"prune","arguments":{"tree":"pear"}}}';

  const request = new Request('https://orchard.example/mcp', { method: 'POST', body });

  const read = await readToolArguments(request);
  const left = await request.text();

  expect({ read, left }).toStrictEqual({ read: { tree: 'pear' }, left: body });
});

test.each([
  ['a listing', { method: 'POST', body: '{"method":"tools/list"}' }],
  ['a request with no body', {}],
])('it reads none from %s', async (_name, init) => {
  const read = await readToolArguments(new Request('https://orchard.example/mcp', init));

  expect(read).toBeNull();
});
