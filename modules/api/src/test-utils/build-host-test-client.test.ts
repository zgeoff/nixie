import { expect, test } from 'bun:test';
import { buildHostTestClient } from './build-host-test-client';

test('it sends each call to the responder as a request to the rpc path', async () => {
  const seen: string[] = [];

  const respond = (request: Request): Promise<Response> => {
    seen.push(`${request.method} ${request.url}`);

    return Promise.resolve(Response.json({ json: [] }));
  };

  const listed = await buildHostTestClient(respond).sessions.list();

  expect(listed).toStrictEqual([]);
  expect(seen).toStrictEqual(['POST http://localhost/rpc/sessions/list']);
});
