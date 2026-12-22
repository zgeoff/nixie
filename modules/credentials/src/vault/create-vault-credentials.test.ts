import { expect, test } from 'bun:test';
import { CredentialRemovedError } from '../held/credential-removed-error';
import { createVaultCredentials, removedSecretText } from './create-vault-credentials';
import type { VaultBackend } from './types';

function setupTest() {
  const state: { counter: number; secret: string | null } = {
    counter: 0,
    secret: 'fern-and-moss-12',
  };

  const reads: string[] = [];

  const backend: VaultBackend = {
    readRemovalCounter: () => Promise.resolve(state.counter),
    readSecret: (_entryID, reader) => {
      reads.push(reader.kind);

      return Promise.resolve(state.secret);
    },
  };

  return {
    state,
    reads,
    credentials: createVaultCredentials(backend),
    handle: { entryID: 'entry-1', removalCounter: 0, label: 'garden forum' },
  };
}

test('it reveals the secret of a live entry', async () => {
  const ctx = setupTest();

  await expect(ctx.credentials.reveal(ctx.handle, 'device-1')).resolves.toBe('fern-and-moss-12');
});

test('it reveals the removed text once the removal counter moved on', async () => {
  const ctx = setupTest();

  ctx.state.counter = 1;

  const result = await ctx.credentials.reveal(ctx.handle, 'device-1');

  expect({ result, reads: ctx.reads }).toStrictEqual({ result: removedSecretText, reads: [] });
});

test('it reveals the removed text when the secret is gone', async () => {
  const ctx = setupTest();

  ctx.state.secret = null;

  await expect(ctx.credentials.reveal(ctx.handle, 'device-1')).resolves.toBe(removedSecretText);
});

test('it hands a fill the secret of a live entry and returns its result', async () => {
  const ctx = setupTest();

  await expect(ctx.credentials.fill(ctx.handle, (secret) => secret.length)).resolves.toBe(16);
});

test('it refuses a fill of a removed entry', async () => {
  const ctx = setupTest();

  ctx.state.counter = 1;

  await expect(ctx.credentials.fill(ctx.handle, () => 'sent')).rejects.toBeInstanceOf(
    CredentialRemovedError,
  );
});

test('it never reads the secret for a fill of a removed entry', async () => {
  const ctx = setupTest();

  ctx.state.counter = 1;

  const outcomes = await Promise.allSettled([ctx.credentials.fill(ctx.handle, () => 'sent')]);

  expect({ reads: ctx.reads, outcomes: outcomes.map((outcome) => outcome.status) }).toStrictEqual({
    reads: [],
    outcomes: ['rejected'],
  });
});

test('it makes a removal wait for a fill in flight', async () => {
  const ctx = setupTest();
  const order: string[] = [];
  const entered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  const fill = ctx.credentials.fill(ctx.handle, async () => {
    entered.resolve();

    await gate.promise;

    order.push('handed');
  });

  await entered.promise;

  const removeEntry = async () => {
    await ctx.credentials.remove('entry-1');

    order.push('removed');
  };

  const removal = removeEntry();

  gate.resolve();

  await Promise.all([fill, removal]);

  expect(order).toStrictEqual(['handed', 'removed']);
});
