import type { TaskRun } from '../types.ts';

// A run that ended well, of a one-off that has a new thread for each start.
export function buildMockRun(overrides: Partial<TaskRun> = {}): TaskRun {
  return {
    runID: 'run-1',
    taskID: 'task-1',
    name: 'Water the ferns',
    threadID: 'tasks/task-1/start-1',
    outcome: 'done',
    failure: null,
    turns: 2,
    dollars: 0.5,
    unpriced: 0,
    report: 'All watered.',
    isReportCut: false,
    openedAtMs: 1_800_000_000_000,
    endedAtMs: 1_800_000_060_000,
    startedBy: null,
    ...overrides,
  };
}
