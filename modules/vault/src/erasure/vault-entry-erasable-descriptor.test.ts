import { expect, test } from 'bun:test';
import { vaultKeysDestroyedCodec } from '../record/vault-keys-destroyed-codec';
import { vaultEntryErasableDescriptor } from './vault-entry-erasable-descriptor';

test('it ends a backup-due wait with the record of destroyed keys, as a lock, an unlock and a removed wrapper write it', () => {
  expect(vaultEntryErasableDescriptor.legacyEnds).toStrictEqual([
    { kind: vaultKeysDestroyedCodec.kind },
  ]);
});
