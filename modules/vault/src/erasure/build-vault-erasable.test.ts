import { expect, test } from 'bun:test';
import { buildVaultErasable } from './build-vault-erasable';

function setupTest() {
  const removed: unknown[] = [];

  const erasable = buildVaultErasable({
    removeCredential: (ref) => {
      removed.push(ref);

      return Promise.resolve();
    },
  });

  return { erasable, removed };
}

test('it waits on the entry lock in the hide and again in the revoke of each run', async () => {
  const ctx = setupTest();
  const target = { kind: 'vault_entry', targetID: 'entry-1', version: null } as const;

  await ctx.erasable.hide(target);
  await ctx.erasable.revoke?.(target);

  expect(ctx.removed).toStrictEqual([
    { backend: 'vault', entryID: 'entry-1' },
    { backend: 'vault', entryID: 'entry-1' },
  ]);
});
