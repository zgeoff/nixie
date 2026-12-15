import { expect, test } from 'bun:test';
import {
  readDefinitionsInForce,
  readSnapshotPolicy,
  writeProposedRule,
} from '@heynixie/definitions';
import { withWriteTransaction } from '@heynixie/log/records';
import type { Rule } from '@heynixie/policy/rules';
import { toolShapes } from '@heynixie/policy/rules';
import { readScenarioRunner } from '@heynixie/policy/test-utils';
import invariant from 'tiny-invariant';
import { startTestRules } from '../test-utils';

async function setupTest() {
  const rules = await startTestRules();

  return {
    ...rules,
    proposeRule: (rule: Omit<Rule, 'id'>) =>
      withWriteTransaction(rules.log.writer, (tx) =>
        writeProposedRule(tx, rules.context, {
          groupHash: 'group-1',
          rule,
          approvals: [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()],
          editOf: null,
        }),
      ),
    readRulesInForce: async () => {
      const inForce = await readDefinitionsInForce(rules.log.writer.db);

      invariant(inForce, 'the seed put definitions in force');

      const snapshot = await readSnapshotPolicy(rules.log.writer.db, inForce.snapshotHash);

      return snapshot.rules;
    },
  };
}

test.each(['computer.browser_click', 'computer.browser_fill'])(
  'it refuses to save an old automatic suggestion for %s',
  async (tool) => {
    toolShapes.set([{ kind: 'temporary', tools: [tool] }]);

    const ctx = await setupTest();

    const proposed = await ctx.proposeRule({
      outcome: 'allow',
      tools: [tool],
      checks: [{ arg: 'element', op: 'eq', value: 'E7' }],
      destinations: ['studio.test'],
    });

    const result = await ctx.answer(proposed.proposalID, 'approve');

    expect(result).toStrictEqual({
      status: 'refused',
      refusal: { error: 'NOT_ALLOWED', reason: 'rule_gone' },
    });
  },
);

test('it allows a job the call that a proposed rule covers once the owner approves the rule', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.proposeRule({
    outcome: 'allow',
    tools: ['home.lights'],
    checks: [{ arg: 'room', op: 'eq', value: 'hall' }],
  });

  const readLights = async () => {
    const scenario = readScenarioRunner({ extraRules: await ctx.readRulesInForce() });

    return scenario.runAll([
      { tool: 'home.lights', args: { room: 'hall', on: false }, context: 'task' },
      { tool: 'home.lights', args: { room: 'study', on: false }, context: 'task' },
    ]);
  };

  const beforeApproval = await readLights();

  await ctx.answer(proposed.proposalID, 'approve');

  const afterApproval = await readLights();

  expect([beforeApproval, afterApproval]).toStrictEqual([
    ['home.lights: ask at stage 9 (no_rule)', 'home.lights: ask at stage 9 (no_rule)'],
    ['home.lights: allow at stage 7', 'home.lights: ask at stage 9 (no_rule)'],
  ]);
});
