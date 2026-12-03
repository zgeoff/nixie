import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildAlwaysAllowRule } from '../rule/build-always-allow-rule';
import { buildAnsweredRuleEntry } from './build-answered-rule-entry';

test('it builds the entry of the rule that always allow stores for a call', () => {
  const answer = buildAlwaysAllowRule({
    shortID: 'k3x9m2p7qa',
    tool: 'home.lights',
    input: { room: 'study' },
    destinations: [],
    content: [],
  });

  invariant(answer, 'the call has a rule for always allow');

  const entry = buildAnsweredRuleEntry(answer.ruleID, answer.form);

  expect(entry.rule).toMatchObject({
    outcome: 'allow',
    tools: ['home.lights'],
    checks: [{ arg: 'room', op: 'eq', value: 'study' }],
  });
});
