import type { TaskDefinition } from '../state/stored-definition.ts';

// What a task that was given one tool has.
export function buildMockDefinition(overrides: Partial<TaskDefinition> = {}): TaskDefinition {
  return {
    actions: [{ name: 'shed.dig', source: 'nixie' }],
    context: { persona: true, memory: false },
    report: 'wake',
    model: null,
    skills: [],
    accounts: [],
    ownNotes: false,
    onlyUses: [],
    startsOn: null,
    ...overrides,
  };
}
