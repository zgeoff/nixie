import { expect, mock, test } from 'bun:test';
import { clearVaultSite } from './clear-vault-site';

test('it clears the site of the entry through the vault', async () => {
  const clearSite = mock<(entryID: string) => Promise<void>>(() => Promise.resolve());

  await clearVaultSite({ service: { clearSite } }, 'entry-1');

  expect(clearSite.mock.calls).toStrictEqual([['entry-1']]);
});

test('it fails the forget of an entry while the vault is off', async () => {
  const cleared = clearVaultSite(null, 'entry-1');

  await expect(cleared).rejects.toThrow(/the vault is off/u);
});
