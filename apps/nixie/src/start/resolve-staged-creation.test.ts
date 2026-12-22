import { expect, test } from 'bun:test';
import { resolveStagedCreation } from './resolve-staged-creation.ts';
import type { HostRefusal } from './types.ts';

function setupTest() {
  return {
    readSearch: () => ({
      close: () => Promise.reject(new Error('the keyword index would not close')),
    }),
  };
}

test('it keeps a refused creation and joins the error of a search close that throws into its detail', async () => {
  const ctx = setupTest();

  const refusal = await resolveStagedCreation(
    Promise.resolve<HostRefusal>({
      kind: 'refused',
      reason: 'staged',
      detail: 'the store is staged',
    }),
    ctx.readSearch,
  );

  expect(refusal).toStrictEqual({
    kind: 'refused',
    reason: 'staged',
    detail: 'the store is staged; search failed to close: the keyword index would not close',
  });
});

test('it keeps a created installation when the search close throws', async () => {
  const ctx = setupTest();

  const created = await resolveStagedCreation(
    Promise.resolve({ kind: 'created' as const, id: 'installation-1' }),
    ctx.readSearch,
  );

  expect(created).toStrictEqual({ kind: 'created', id: 'installation-1' });
});

test("it rethrows the creation's own error when the search close throws too", async () => {
  const ctx = setupTest();
  const create = Promise.reject(new Error('a starter rule names no actor'));

  await expect(resolveStagedCreation(create, ctx.readSearch)).rejects.toThrowWithMessage(
    Error,
    'a starter rule names no actor',
  );
});
