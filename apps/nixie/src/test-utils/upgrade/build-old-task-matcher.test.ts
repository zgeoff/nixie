import { expect, test } from 'bun:test';
import { buildOldTaskMatcher } from './build-old-task-matcher.ts';

test.each([
  { taskName: 'Seed count', system: 'You are "Seed count", a task of nixie.', matches: true },
  { taskName: 'Seed count', system: 'You are "Pond check", a task of nixie.', matches: false },
  { taskName: 'Seed count', system: 'You answer in the conversation.', matches: false },
  { taskName: null, system: 'You answer in the conversation.', matches: true },
  { taskName: null, system: 'You are "Seed count", a task of nixie.', matches: false },
])('it answers $matches for the task $taskName and the prompt $system', (row) => {
  expect(buildOldTaskMatcher(row.taskName)({ system: row.system })).toBe(row.matches);
});
