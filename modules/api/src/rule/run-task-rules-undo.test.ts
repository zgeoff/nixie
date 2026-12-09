import { expect, test } from 'bun:test';
import { requestDefinitionChange } from '@heynixie/definitions';
import { buildTestDefineInput } from '@heynixie/definitions/test-utils';
import { readProposal } from '@heynixie/proposals';
import invariant from 'tiny-invariant';
import { seedIdentity } from '../test-utils/seed-identity';
import { startTestRules } from '../test-utils/start-test-rules';
import { runTaskRulesUndo } from './run-task-rules-undo';

async function setupTest() {
  const ctx = await startTestRules();
  const seeded = await seedIdentity(ctx.context);

  return {
    ...ctx,
    define: (tools: readonly string[]) =>
      requestDefinitionChange(ctx.definitions, {
        kind: 'define',
        input: buildTestDefineInput({ tools: [...tools] }),
      }),
    undefine: () =>
      requestDefinitionChange(ctx.definitions, {
        kind: 'undefine',
        definitionID: 'water-the-tomatoes',
      }),
    readProposal: (shortID: string) => readProposal(ctx.context.log.writer.db, shortID),
    undo: (proposalID: string, clientActionID: string = crypto.randomUUID()) =>
      runTaskRulesUndo(ctx.context, ctx.definitions, seeded.caller, {
        proposalID,
        clientActionID,
      }),
  };
}

test('it opens one always-ask task_rules card when a defined job would ask at each run', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  const row = await ctx.readProposal(result.ruleProposal);

  expect([row?.cause, row?.riskClass, row?.state]).toStrictEqual([
    'task_rules',
    'always_ask',
    'pending',
  ]);
});

test('it lets a run of the job call its tool without asking once the card is approved', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  const row = await ctx.readProposal(result.ruleProposal);

  invariant(row);

  await ctx.answer(row.id, 'approve');

  const decided = await ctx.decideTaskCall('water-the-tomatoes', 'time.now');

  expect(decided.decision.outcome).toBe('allow');
});

test('it still asks for the tool in a run of another job after the approval', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  const row = await ctx.readProposal(result.ruleProposal);

  invariant(row);

  await ctx.answer(row.id, 'approve');

  const decided = await ctx.decideTaskCall('feed-the-cat', 'time.now');

  expect(decided.decision.outcome).toBe('ask');
});

test('it asks again after an Undo, and names no rule left', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  const row = await ctx.readProposal(result.ruleProposal);

  invariant(row);

  await ctx.answer(row.id, 'approve');

  const undone = await ctx.undo(row.id);
  const decided = await ctx.decideTaskCall('water-the-tomatoes', 'time.now');

  expect({ undone, outcome: decided.decision.outcome }).toStrictEqual({
    undone: { status: 'done', undone: expect.arrayContaining(['ask-clock']), left: [] },
    outcome: 'ask',
  });
});

test('it leaves a rule edited since the approval, and names it', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  const row = await ctx.readProposal(result.ruleProposal);

  invariant(row);

  await ctx.answer(row.id, 'approve');

  await ctx.writeRepoRule(
    'ask-clock',
    'ask-clock:\n  outcome: ask\n  tools: [time.now, web.fetch]\n',
  );

  const undone = await ctx.undo(row.id);

  expect(undone).toMatchObject({
    status: 'done',
    left: [{ ruleID: 'ask-clock', reason: 'edited' }],
  });
});

test("it retires the job's exception and applies the repo's deny when the repo moves the rule", async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  const row = await ctx.readProposal(result.ruleProposal);

  invariant(row);

  await ctx.answer(row.id, 'approve');
  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: deny\n  tools: [time.now]\n');

  const decided = await ctx.decideTaskCall('water-the-tomatoes', 'time.now');

  expect(decided.decision.outcome).toBe('deny');
});

test('it refuses a second Undo of the same approval as not found', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  const row = await ctx.readProposal(result.ruleProposal);

  invariant(row);

  await ctx.answer(row.id, 'approve');
  await ctx.undo(row.id);

  const second = await ctx.undo(row.id);

  expect(second).toStrictEqual({ status: 'not_found' });
});

test('it returns the first answer to a retry of an Undo with the same action ID', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  const row = await ctx.readProposal(result.ruleProposal);

  invariant(row);

  await ctx.answer(row.id, 'approve');

  const actionID = crypto.randomUUID();

  const first = await ctx.undo(row.id, actionID);
  const retried = await ctx.undo(row.id, actionID);

  expect(retried).toStrictEqual(first);
});

test('it takes the job rules back when the job is undefined', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  const row = await ctx.readProposal(result.ruleProposal);

  invariant(row);

  await ctx.answer(row.id, 'approve');
  await ctx.undefine();

  const decided = await ctx.decideTaskCall('water-the-tomatoes', 'time.now');

  expect(decided.decision.outcome).toBe('ask');
});

test('it withdraws the open card when the job is undefined before an answer', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  await ctx.undefine();

  const row = await ctx.readProposal(result.ruleProposal);

  expect(row?.state).toBe('withdrawn');
});

test('it keeps the rules and opens no card when a redefine changes only the name', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const first = await ctx.define(['time.now']);

  invariant(first.status === 'changed' && first.ruleProposal !== undefined);

  const row = await ctx.readProposal(first.ruleProposal);

  invariant(row);

  await ctx.answer(row.id, 'approve');

  const renamed = await requestDefinitionChange(ctx.definitions, {
    kind: 'define',
    input: buildTestDefineInput({
      definitionID: 'water-the-tomatoes',
      name: 'Water the greenhouse',
      tools: ['time.now'],
    }),
  });

  const decided = await ctx.decideTaskCall('water-the-tomatoes', 'time.now');

  expect({
    ruleProposal: renamed.status === 'changed' ? renamed.ruleProposal : 'refused',
    outcome: decided.decision.outcome,
  }).toStrictEqual({ ruleProposal: undefined, outcome: 'allow' });
});

test('it refuses the approval with CONFLICT when the ask rule changed after the card opened', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoRule('ask-clock', 'ask-clock:\n  outcome: ask\n  tools: [time.now]\n');

  const result = await ctx.define(['time.now']);

  invariant(result.status === 'changed' && result.ruleProposal !== undefined);

  const row = await ctx.readProposal(result.ruleProposal);

  invariant(row);

  await ctx.writeRepoRule(
    'ask-clock',
    'ask-clock:\n  outcome: ask\n  tools: [time.now, web.fetch]\n',
  );

  const answered = await ctx.answer(row.id, 'approve');

  expect(answered).toMatchObject({ status: 'refused', refusal: { error: 'CONFLICT' } });
});
