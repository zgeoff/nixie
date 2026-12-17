import type { RuleCall } from '../rules/types.ts';

// A call of the assistant in the conversation that writes a note, with the given fields replaced.
export function buildMockRuleCall(overrides: Partial<RuleCall> = {}): RuleCall {
  return {
    operation: 'notebook.write',
    effects: ['write'],
    context: 'conversation',
    task: null,
    input: { title: 'groceries', body: 'eggs' },
    nowMs: Date.UTC(2031, 2, 4),
    ...overrides,
  };
}
