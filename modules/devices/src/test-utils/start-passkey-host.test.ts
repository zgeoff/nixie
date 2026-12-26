import { expect, test } from 'bun:test';
import { startPasskeyHost } from './start-passkey-host.ts';

test('it starts a host where a signed-in browser adds a passkey', async () => {
  const host = await startPasskeyHost();
  const laptop = await host.signIn('Laptop');
  const added = await host.addPasskey(laptop);
  const result = await host.call('devices.list-passkeys', {});

  expect(result).toMatchObject([{ passkeyID: added.passkeyID, label: 'Laptop' }]);
});

test('it starts again at another address with the passkeys it had', async () => {
  const host = await startPasskeyHost();
  const laptop = await host.signIn('Laptop');

  await host.addPasskey(laptop);
  await host.restart('https://garden.example');

  const hasPasskey = await host.device().taps.readHasPasskey();
  const passkeys = await host.call('devices.list-passkeys', {});

  expect({ hasPasskey, count: passkeys.length }).toStrictEqual({ hasPasskey: false, count: 1 });
});
