import type { WholeDefinition } from '../state/stored-definition.ts';

// What a task has that names nothing. A task on a trigger reports at the next turn, because nobody
// waits for it.
export function buildNewDefinition(startsOn: string | null): WholeDefinition {
  return {
    actions: null,
    places: [],
    context: { persona: true, memory: true },
    limits: { turns: null, dollars: null },
    report: startsOn === null ? 'wake' : 'next-turn',
    model: null,
    skills: [],
    accounts: [],
    ownNotes: false,
    onlyUses: [],
    startsOn,
  };
}
