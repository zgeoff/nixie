import { expect, test } from 'bun:test';
import { formatApprovalCause } from './format-approval-cause';

function setupTest() {
  return {
    buildCauseFacts: (cause: string) => ({ proposal: { cause }, body: {} }),
  };
}

test.each([
  ['no_rule', 'Your rules don’t cover this action here.'],
  ['condition_error', 'Nixie couldn’t check a condition in your rules.'],
  ['ask_rule', 'Your rules require approval for this action.'],
  ['always_ask', 'You always review this kind of action.'],
  ['outside_steering', 'Your rules don’t cover this destination.'],
  ['skill_write', 'nixie wants to change one of its skills.'],
  ['proposed_rule', 'You approved this kind of action 3 times. You can now save a rule for it.'],
  ['mandate', 'Nixie can act on its own until the mandate ends.'],
  ['mcp_config', 'Your settings add an MCP server or expand its permissions.'],
  ['mcp_allow', 'An MCP server changed the inputs a tool accepts.'],
  ['rule_widening', 'This change allows more actions under an existing rule.'],
  ['task_rules', 'Without these rules, nixie would ask each time the job runs.'],
])('it words the cause %s in plain words', (cause, text) => {
  const ctx = setupTest();

  expect(formatApprovalCause(ctx.buildCauseFacts(cause))).toBe(text);
});

test('it words a cause it does not know as a generic reason', () => {
  const ctx = setupTest();

  expect(formatApprovalCause(ctx.buildCauseFacts('a_later_cause'))).toBe(
    'Nixie needs your approval.',
  );
});
