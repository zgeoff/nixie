import { expect, test } from 'bun:test';
import { createFakeProxies } from './create-fake-proxies.ts';

test('it gives each proxy a port of its own, open until its signal and taken until its close', async () => {
  const fake = createFakeProxies();

  const end = new AbortController();

  const kept = { scan: () => null, carriesPages: true, signal: new AbortController().signal };

  const first = await fake.guestProxies.start({ ...kept, signal: end.signal });
  const second = await fake.guestProxies.start(kept);

  end.abort();

  const whileCut = { open: [...fake.open], taken: [...fake.taken] };

  first.close();

  expect({ whileCut, taken: [...fake.taken] }).toStrictEqual({
    whileCut: { open: [[second.port, kept]], taken: [first.port, second.port] },
    taken: [second.port],
  });
});
