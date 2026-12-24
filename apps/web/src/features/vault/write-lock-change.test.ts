import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { writeLockChange } from './write-lock-change.ts';

test('it sends each change of the lock as a press of its own, though only its copy differs', async () => {
  const stub = buildStubNixie({ 'vault.add-lock-copy': { passkeyID: 'passkey-1' } });
  const change = { publicKeyDigest: 'digest-1', passkeyID: 'passkey-1' };
  const evidence = { id: 'fern' };

  await writeLockChange(stub.nixie, 'vault.add-lock-copy', { ...change, copy: 'a1' }, evidence);
  await writeLockChange(stub.nixie, 'vault.add-lock-copy', { ...change, copy: 'b2' }, evidence);

  const ids = new Set(stub.calls.map((call) => String(call.clientActionID)));

  expect({ sent: stub.calls.length, ids: ids.size }).toStrictEqual({ sent: 2, ids: 2 });
});
