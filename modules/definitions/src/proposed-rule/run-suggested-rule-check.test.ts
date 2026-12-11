import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { readTestProjectionDrift, startTestLog } from '@heynixie/log/test-utils';
import { actionAnsweredCodec } from '@heynixie/policy/action';
import { runSuggestedRuleCheck } from './run-suggested-rule-check';
import { runSuggestedRuleChecks } from './run-suggested-rule-checks';
import { suggestedRuleAnswersProjection } from './suggested-rule-answers-projection';
import { suggestedRuleGroupsProjection } from './suggested-rule-groups-projection';

async function setupTest() {
  const testLog = await startTestLog();

  const log = {
    ...testLog.log,
    projections: [
      ...testLog.log.projections,
      suggestedRuleAnswersProjection,
      suggestedRuleGroupsProjection,
    ],
  };

  const context = {
    log,
    clock: testLog.clock,
    definitions: () => ({ snapshotHash: 'snapshot-1' }),
  };

  const settings = { approvals: 3, windowDays: 30, quietDays: 14 };

  return {
    log,
    writeApproval: (proposalID: string, groupHash: string) =>
      writeRecords(log, [
        {
          kind: actionAnsweredCodec.kind,
          definitions: { snapshotHash: 'snapshot-1' },
          payload: actionAnsweredCodec.encode({
            proposalID,
            shortID: 'A7',
            answer: 'approved',
            choice: 'approve',
            groupHash,
          }),
        },
      ]),
    runCheck: (groupHash: string) => runSuggestedRuleCheck(context, settings, groupHash),
    runStartChecks: () => runSuggestedRuleChecks(context, settings),
  };
}

test('#runSuggestedRuleCheck leaves the group as a rebuild from the log writes it', async () => {
  const ctx = await setupTest();

  await ctx.writeApproval('proposal-1', 'group-kettle');
  await ctx.runCheck('group-kettle');

  const drift = await readTestProjectionDrift(ctx.log);

  expect(drift).toStrictEqual([]);
});

test('#runSuggestedRuleChecks checks a group whose answer no check has seen', async () => {
  const ctx = await setupTest();

  await ctx.writeApproval('proposal-1', 'group-kettle');

  const checked = await ctx.runStartChecks();

  expect(checked).toStrictEqual(1);
});

test('#runSuggestedRuleChecks skips a group that was checked after its last answer', async () => {
  const ctx = await setupTest();

  await ctx.writeApproval('proposal-1', 'group-kettle');
  await ctx.runCheck('group-kettle');

  const checked = await ctx.runStartChecks();

  expect(checked).toStrictEqual(0);
});

test('#runSuggestedRuleChecks checks a group that gained an answer after its last check', async () => {
  const ctx = await setupTest();

  await ctx.writeApproval('proposal-1', 'group-kettle');
  await ctx.runCheck('group-kettle');
  await ctx.writeApproval('proposal-2', 'group-kettle');

  const checked = await ctx.runStartChecks();

  expect(checked).toStrictEqual(1);
});

test('#runSuggestedRuleChecks still skips a checked group after a rebuild from the log', async () => {
  const ctx = await setupTest();

  await ctx.writeApproval('proposal-1', 'group-kettle');
  await ctx.runCheck('group-kettle');

  await readTestProjectionDrift(ctx.log);

  const checked = await ctx.runStartChecks();

  expect(checked).toStrictEqual(0);
});
