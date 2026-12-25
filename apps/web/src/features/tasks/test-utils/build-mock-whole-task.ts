import type { WholeTask } from '../types.ts';
import { buildMockTask } from './build-mock-task.ts';

// An open task that rests, with everything it was given.
export function buildMockWholeTask(overrides: Partial<WholeTask> = {}): WholeTask {
  return {
    ...buildMockTask(),
    brief: 'Water each fern.',
    when: null,
    actions: null,
    places: [],
    limits: { turns: null, dollars: null },
    reports: 'next-turn',
    model: null,
    skills: [],
    accounts: [],
    ownNotes: false,
    context: { persona: true, memory: true },
    threadID: 'tasks/task-1',
    passed: [],
    unread: [],
    ...overrides,
  };
}
