import type { TaskDefinition } from '../state/stored-definition.ts';

// What a task that was given one tool and two dollars has.
export function buildMockDefinition(overrides: Partial<TaskDefinition> = {}): TaskDefinition {
  return {
    actions: [{ name: 'shed.dig', source: 'nixie' }],
    places: [],
    context: { persona: true, memory: false },
    limits: { turns: null, dollars: 2, uses: { 'shed.dig': 3 } },
    report: 'wake',
    model: null,
    skills: null,
    accounts: [],
    ownNotes: false,
    onlyUses: [],
    startsOn: null,
    ...overrides,
  };
}
