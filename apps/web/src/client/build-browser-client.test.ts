import { expect, test } from 'bun:test';
import { buildBrowserClient } from './build-browser-client';

test('it sends each call through the fetch it is given', async () => {
  const sent: string[] = [];

  const client = buildBrowserClient((url) => {
    sent.push(url);

    return Promise.resolve(Response.json({ json: { sessions: [] } }));
  });

  await client.sessions.list();

  expect(sent).toHaveLength(1);
});
