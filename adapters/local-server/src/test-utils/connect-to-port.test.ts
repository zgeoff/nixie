import { expect, test } from 'bun:test';
import { connectToPort } from './connect-to-port.ts';

test('it says whether something listens on the port', async () => {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('peas') });
  const port = server.port ?? 0;

  const open = await connectToPort('127.0.0.1', port);

  await server.stop(true);

  const closed = await connectToPort('127.0.0.1', port);

  expect({ open, closed }).toStrictEqual({ open: 'connected', closed: 'ECONNREFUSED' });
});
