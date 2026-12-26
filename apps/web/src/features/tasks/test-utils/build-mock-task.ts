import type { OutputOf } from '@heynixie/contract';

type Task = OutputOf<'tasks.list'>['tasks'][number];

// An open task that rests, which nothing starts by itself.
export function buildMockTask(overrides: Partial<Task> = {}): Task {
  return {
    taskID: 'task-1',
    name: 'Water the ferns',
    about: 'Water each fern.',
    isOngoing: true,
    state: 'waiting',
    isAsking: false,
    isPausedByNixie: false,
    tools: [],
    startsOn: null,
    startsWhen: null,
    nextAtMs: null,
    triggerID: null,
    report: null,
    problem: null,
    run: null,
    waitsFor: [],
    waitedForBy: [],
    startedBy: null,
    openActions: 0,
    lastActiveAtMs: 1_800_000_000_000,
    createdAtMs: 1_800_000_000_000,
    endedAtMs: null,
    ...overrides,
  };
}
