import { expect, test } from 'bun:test';
import { createFakeProxies } from './create-fake-proxies.ts';

test('it gives each proxy a port of its own until its signal ends it', async () => {
  const fake = createFakeProxies();

  const end = new AbortController();

  const kept = { scan: () => null, canTunnel: true, signal: new AbortController().signal };

  const first = await fake.guestProxies.start({ ...kept, signal: end.signal });
  const second = await fake.guestProxies.start(kept);

  end.abort();

  expect({ isShared: first.port === second.port, open: [...fake.open] }).toStrictEqual({
    isShared: false,
    open: [[second.port, kept]],
  });
});
