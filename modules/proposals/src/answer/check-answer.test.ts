import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { proposeInTransaction } from '../propose/propose-in-transaction';
import { startTestProposals } from '../test-utils/start-test-proposals';
import { answerProposal } from './answer-proposal';
import type { ProposalKindHandler } from './proposal-kind-handler';

interface PlaceAnswer {
  readonly markKnown?: true;
  readonly placeHash?: string;
  readonly choice?: 'approve' | 'decline';
  readonly mail?: { readonly subject?: string; readonly text?: string };
  readonly actionHash?: string | null;
}

async function setupTest() {
  const placeHashes = { hash: 'place-hash' };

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
        place: { hash: placeHashes.hash },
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
          ...(extra.markKnown === undefined ? {} : { markKnown: extra.markKnown }),
          ...(extra.placeHash === undefined ? {} : { placeHash: extra.placeHash }),
        },
        { family: 'action' },
      ),
  };
}

test('it refuses a Mark known answer that echoes the action hash without the place hash', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ markKnown: true });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'NOT_ALLOWED', reason: 'place_hash' },
  });
});

test('it refuses a Mark known answer that echoes another place hash', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ markKnown: true, placeHash: 'place-other-hash' });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'CONFLICT', current: { actionHash: 'hash-a', ruleHash: null } },
  });
});

test('it refuses a place hash with no Mark known answer', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ placeHash: ctx.placeHashes.hash });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'NOT_ALLOWED', reason: 'mark_choice' },
  });
});

test('it refuses a Mark known answer that declines', async () => {
  const ctx = await setupTest();

  const outcome = await ctx.answer({
    markKnown: true,
    placeHash: ctx.placeHashes.hash,
    choice: 'decline',
  });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'NOT_ALLOWED', reason: 'mark_choice' },
  });
});

test('it answers a Mark known answer with no passkey, though the row is routine', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.answer({ markKnown: true, placeHash: ctx.placeHashes.hash });

  expect(outcome.status).toBe('answered');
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
