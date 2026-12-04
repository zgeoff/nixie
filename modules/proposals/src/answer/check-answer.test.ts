import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { proposeInTransaction } from '../propose/propose-in-transaction';
import { startTestProposals } from '../test-utils/start-test-proposals';
import { answerProposal } from './answer-proposal';
import type { ProposalKindHandler } from './proposal-kind-handler';

interface PlaceAnswer {
  readonly trust?: 'read' | 'act';
  readonly placeHash?: string;
  readonly choice?: 'approve' | 'decline';
  readonly mail?: { readonly subject?: string; readonly text?: string };
  readonly actionHash?: string | null;
}

async function setupTest() {
  const placeHashes = { read: 'place-read-hash', act: 'place-act-hash' };

  // what the handler says the call is now, as a card that its entry changed under reads
  const current = { suffix: '' };

  const actionHandler: ProposalKindHandler = {
    family: 'action',
    lapseIntervalMs: () => 24 * 60 * 60 * 1000,
    ownsTransaction: false,
    readBodies: () => Promise.resolve(new Map()),
    readHashes: (_db, row) =>
      Promise.resolve({
        action: `${row.actionHash}${current.suffix}`,
        rule: null,
        place: placeHashes,
      }),
    approve: (_run, row) =>
      Promise.resolve({
        status: 'done',
        result: { proposalID: row.id, state: 'approved' },
        usedBy: null,
        detail: null,
        otherStakes: [],
      }),
    discard: () => Promise.reject(new Error('no discard in this test')),
  };

  const proposals = await startTestProposals({ handlers: [actionHandler] });

  const proposed = await withWriteTransaction(proposals.log.writer, (tx) =>
    proposeInTransaction(proposals.deps, tx, {
      family: 'action',
      kind: 'action',
      cause: 'outside_steering',
      riskClass: 'routine',
      actionHash: 'hash-a',
      ruleHash: null,
      thread: 'task-a',
      taskID: null,
      deadlineAt: null,
      sameThing: null,
    }),
  );

  return {
    placeHashes,
    markChanged: () => {
      current.suffix = ':entry_changed';
    },
    answer: (extra: PlaceAnswer) =>
      answerProposal(
        proposals.deps,
        {
          proposalID: proposed.proposalID,
          actionHash: extra.actionHash === undefined ? 'hash-a' : extra.actionHash,
          choice: extra.choice ?? 'approve',
          identityID: 'owner',
          ...(extra.mail === undefined ? {} : { mail: extra.mail }),
          ...(extra.trust === undefined ? {} : { trust: extra.trust }),
          ...(extra.placeHash === undefined ? {} : { placeHash: extra.placeHash }),
        },
        { family: 'action' },
      ),
  };
}

test('it refuses a trust answer that echoes the action hash without the place hash', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ trust: 'read' });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'NOT_ALLOWED', reason: 'place_hash' },
  });
});

test('it refuses a trust answer that echoes the place hash of the other level', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ trust: 'read', placeHash: ctx.placeHashes.act });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'CONFLICT', current: { actionHash: 'hash-a', ruleHash: null } },
  });
});

test('it refuses a place hash with no trust level', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ placeHash: ctx.placeHashes.read });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'NOT_ALLOWED', reason: 'trust_choice' },
  });
});

test('it refuses a trust answer that declines', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.answer({
    trust: 'read',
    placeHash: ctx.placeHashes.read,
    choice: 'decline',
  });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'NOT_ALLOWED', reason: 'trust_choice' },
  });
});

test('it answers a trust to read on a routine row with no passkey', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ trust: 'read', placeHash: ctx.placeHashes.read });

  expect(outcome).toMatchObject({ status: 'answered', result: { state: 'approved' } });
});

test('it asks for the passkey on a trust to act, though the row is routine', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ trust: 'act', placeHash: ctx.placeHashes.act });

  expect(outcome).toStrictEqual({
    status: 'passkey_refused',
    refusal: { error: 'PASSKEY_REQUIRED' },
  });
});

test('it answers an approval of an action row that carries a mail edit', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ mail: { text: 'Hello.' } });

  expect(outcome.status).toBe('answered');
});

test('it refuses a mail edit on a decline', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ choice: 'decline', mail: { text: 'Hello.' } });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'NOT_ALLOWED', reason: 'mail' },
  });
});

test('it refuses a mail edit against a stale action hash before it reads the edit', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ actionHash: 'hash-old', mail: { text: 'Hello.' } });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'CONFLICT', current: { actionHash: 'hash-a', ruleHash: null } },
  });
});

test('it refuses an answer that names no hash when the handler reads the call as changed', async () => {
  const ctx = await setupTest();

  ctx.markChanged();

  const outcome = await ctx.answer({ actionHash: null });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: {
      error: 'CONFLICT',
      current: { actionHash: 'hash-a:entry_changed', ruleHash: null },
    },
  });
});

test('it takes an answer that names no hash when the call is as it was proposed', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ actionHash: null });

  expect(outcome).toMatchObject({ status: 'answered' });
});
