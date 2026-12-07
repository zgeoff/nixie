import { expect, test } from 'bun:test';
import { bindChallenge } from './bind-challenge';
import type { RequestedChallengeFor } from './challenge-for';

function setupTest() {
  const reveal = {
    kind: 'locked_answer',
    account: 'forum',
    op: 'reveal',
  } satisfies RequestedChallengeFor;

  const groupAdd = {
    kind: 'vault_write',
    request: { op: 'group_add', name: 'club' },
  } satisfies RequestedChallengeFor;

  return { reveal, groupAdd };
}

test('it returns null for a reveal check where the vault is off', async () => {
  const ctx = setupTest();

  const bound = await bindChallenge({}, ctx.reveal);

  expect(bound).toBeNull();
});

test('it returns null for a vault write check where the vault is off', async () => {
  const ctx = setupTest();

  const bound = await bindChallenge({}, ctx.groupAdd);

  expect(bound).toBeNull();
});

test('it returns null for a reveal check before the vault starts', async () => {
  const ctx = setupTest();

  const bound = await bindChallenge({ readVaultBinder: () => null }, ctx.reveal);

  expect(bound).toBeNull();
});

test('it returns null for a vault write check before the vault starts', async () => {
  const ctx = setupTest();

  const bound = await bindChallenge({ readVaultBinder: () => null }, ctx.groupAdd);

  expect(bound).toBeNull();
});

test('it binds a vault write to the digest that the vault makes of its request', async () => {
  const ctx = setupTest();

  const bound = await bindChallenge(
    { readVaultBinder: () => (request) => Promise.resolve(`digest-of-${request.op}`) },
    ctx.groupAdd,
  );

  expect(bound).toStrictEqual({
    kind: 'vault_write',
    op: 'group_add',
    digest: 'digest-of-group_add',
  });
});

test('it keeps a reveal check as it was asked where the vault is on', async () => {
  const ctx = setupTest();

  const bound = await bindChallenge(
    { readVaultBinder: () => () => Promise.resolve('unused') },
    ctx.reveal,
  );

  expect(bound).toStrictEqual(ctx.reveal);
});

test('it returns a check that is not about the vault as it was asked', async () => {
  const requested = {
    kind: 'admin',
    action: 'set_model_key',
    target: 'work-key',
  } satisfies RequestedChallengeFor;

  const bound = await bindChallenge({}, requested);

  expect(bound).toStrictEqual(requested);
});

test('it binds an update of a locked entry to the keyed digest of its fields, with no password', async () => {
  const requested = {
    kind: 'locked_answer',
    account: 'forum',
    op: 'update',
    fields: { account: 'forum', secret: { password: 'Nq8-another-password-31' } },
  } satisfies RequestedChallengeFor;

  const bound = await bindChallenge(
    { readVaultBinder: () => (request) => Promise.resolve(`digest-of-${request.op}`) },
    requested,
  );

  expect(bound).toStrictEqual({
    kind: 'locked_answer',
    account: 'forum',
    op: 'update',
    digest: 'digest-of-update',
  });
});

test.each(['set_up', 'recovery_code'] as const)(
  'it binds a %s check to its op alone, whatever else the request names',
  async (op) => {
    const requested = {
      kind: 'locked_answer',
      op,
      account: 'forum',
      proposalID: 'proposal-1',
    } satisfies RequestedChallengeFor;

    const bound = await bindChallenge(
      { readVaultBinder: () => () => Promise.resolve('unused') },
      requested,
    );

    expect(bound).toStrictEqual({ kind: 'locked_answer', op });
  },
);
