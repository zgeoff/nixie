import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildPolicyCall } from '../test-utils/build-policy-call';
import { buildRuleEntry } from '../test-utils/build-rule-entry';
import {
  buildTestDecisionPoint,
  buildTestDeclaration,
} from '../test-utils/build-test-decision-point';
import { replayDecision } from './replay-decision';
import { toStoredDecision } from './to-stored-decision';

test('it keeps the note effect a historical call supplied when replaying its decision', async () => {
  const ctx = buildTestDecisionPoint({
    rules: [
      buildRuleEntry('archive', { outcome: 'allow', effects: ['note'] }),
      buildRuleEntry('fallback', { outcome: 'allow' }),
    ],
  });

  const call = buildPolicyCall({ effects: ['note'] });

  const original = await ctx.decide(call);

  const replayed = await replayDecision(ctx.replay, {
    tool: call.tool,
    input: {},
    destinations: call.destinations,
    decision: toStoredDecision(original.decision, call),
    snapshot: call.snapshot,
    at: call.at,
  });

  expect(replayed?.decision.rule?.id).toBe('archive');
});

test.each([
  ['1', { declaration: null }, {}],
  ['2', {}, { toolList: ['other'] }],
  ['3', { rules: [buildRuleEntry('deny-sends', { outcome: 'deny', effects: ['send'] })] }, {}],
  ['4', { declaration: buildTestDeclaration({ effects: ['spend'], destinations: [] }) }, {}],
  ['6', { rules: [buildRuleEntry('ask-sends', { outcome: 'ask', effects: ['send'] })] }, {}],
  ['7', { rules: [buildRuleEntry('allow-sends', { outcome: 'allow', effects: ['send'] })] }, {}],
  ['8', { declaration: buildTestDeclaration({ effects: ['memory_write'], destinations: [] }) }, {}],
  ['9', { declaration: buildTestDeclaration({ effects: ['write'], destinations: [] }) }, {}],
] as const)(
  'it replays the decision of stage %s from its record to the same decision',
  async (_stage, setup, call) => {
    const ctx = buildTestDecisionPoint(setup);
    const policyCall = buildPolicyCall(call);

    const original = await ctx.decide(policyCall);

    const replayed = await replayDecision(ctx.replay, {
      tool: policyCall.tool,
      input: {},
      destinations: policyCall.destinations,
      decision: toStoredDecision(original.decision, policyCall),
      snapshot: policyCall.snapshot,
      at: policyCall.at,
    });

    expect(replayed).toStrictEqual(original);
  },
);

test.each([
  { title: 'an allow at stage 8', outcome: 'allow', stage: 8, cause: undefined },
  { title: 'an ask at stage 9', outcome: 'ask', stage: 9, cause: 'no_rule' },
] as const)(
  'it replays a record from before the consent checker went, $title, as the outcome it recorded',
  async (row) => {
    const ctx = buildTestDecisionPoint({
      declaration: buildTestDeclaration({ effects: ['write'], destinations: [] }),
    });

    const policyCall = buildPolicyCall({ turnMessageSequence: 7 });

    const answered = await ctx.decide(policyCall);

    const stored = toStoredDecision(answered.decision, policyCall);

    invariant(stored.inputs, 'a stored decision holds its inputs');

    const replayed = await replayDecision(ctx.replay, {
      tool: policyCall.tool,
      input: {},
      destinations: [],
      decision: {
        inputs: stored.inputs,
        rule: null,
        outcome: row.outcome,
        stage: row.stage,
        ...(row.cause === undefined ? {} : { cause: row.cause }),
        consentCheck: { messageSequences: [7], codeCheck: 'pass', checker: 'yes' },
      },
      snapshot: policyCall.snapshot,
      at: policyCall.at,
    });

    expect(replayed).toStrictEqual({
      decision: {
        outcome: row.outcome,
        stage: row.stage,
        rule: null,
        ...(row.cause === undefined ? {} : { cause: row.cause }),
        destinations: [],
        snapshot: policyCall.snapshot,
      },
      sentence: null,
    });
  },
);

test('it replays a send that a rule covers today as the ask it recorded, at the stage that no longer exists', async () => {
  const ctx = buildTestDecisionPoint({
    rules: [
      buildRuleEntry('allow-all-sends', {
        outcome: 'allow',
        effects: ['send'],
        destinations: ['*'],
      }),
    ],
  });

  const policyCall = buildPolicyCall({
    destinations: [{ value: 'sam@example.org' }],
  });

  const answered = await ctx.decide(policyCall);

  const stored = toStoredDecision(answered.decision, policyCall);

  const replayed = await replayDecision(ctx.replay, {
    tool: policyCall.tool,
    input: {},
    destinations: policyCall.destinations,
    decision: {
      ...stored,
      outcome: 'ask',
      stage: 5,
      rule: null,
      cause: 'outside_steering',
      permissions: [null],
    },
    snapshot: policyCall.snapshot,
    at: policyCall.at,
  });

  expect(replayed).toStrictEqual({
    decision: {
      outcome: 'ask',
      stage: 5,
      rule: null,
      destinations: [{ value: 'sam@example.org' }],
      snapshot: policyCall.snapshot,
    },
    sentence: null,
  });
});

test('it replays a record from before the consent checker went as the decision it recorded', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['write'], destinations: [] }),
  });

  const policyCall = buildPolicyCall({
    destinations: [{ value: 'sam@example.org' }],
  });

  const answered = await ctx.decide(policyCall);

  const stored = toStoredDecision(answered.decision, policyCall);

  const replayed = await replayDecision(ctx.replay, {
    tool: policyCall.tool,
    input: {},
    destinations: policyCall.destinations,
    decision: {
      ...stored,
      outcome: 'allow',
      stage: 7,
      rule: null,
      permissions: [{ by: 'rule', ruleID: 'allow-sends' }],
      consentCheck: { messageSequences: [7], codeCheck: 'pass', checker: 'yes' },
    },
    snapshot: policyCall.snapshot,
    at: policyCall.at,
  });

  expect([replayed?.decision.outcome, replayed?.decision.stage]).toStrictEqual(['allow', 7]);
});

test('it has no replay for a record from before the full decision point', async () => {
  const ctx = buildTestDecisionPoint();

  const replayed = await replayDecision(ctx.replay, {
    tool: 'mail.send',
    input: {},
    destinations: [],
    decision: { outcome: 'allow', stage: 3, rule: { id: 'allow-reads', revision: 1 } },
    snapshot: 'snapshot-1',
    at: 1,
  });

  expect(replayed).toBeNull();
});
