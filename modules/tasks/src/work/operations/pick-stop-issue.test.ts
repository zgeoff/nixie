import { expect, test } from 'bun:test';
import { pickStopIssue } from './pick-stop-issue.ts';

test.each([
  {
    title: 'lets the user and the conversation stop any task',
    stopperID: null,
    facts: { taskID: 'task-1', startsOn: 'time.repeats', isWorking: true },
    issue: null,
  },
  {
    title: 'lets a task stop another that rests and has no trigger',
    stopperID: 'task-2',
    facts: { taskID: 'task-1', startsOn: null, isWorking: false },
    issue: null,
  },
  {
    title: 'keeps a task from stopping itself',
    stopperID: 'task-1',
    facts: { taskID: 'task-1', startsOn: null, isWorking: true },
    issue: 'own-task' as const,
  },
  {
    title: 'keeps a task from stopping one that a trigger starts',
    stopperID: 'task-2',
    facts: { taskID: 'task-1', startsOn: 'time.repeats', isWorking: false },
    issue: 'has-when' as const,
  },
  {
    title: 'keeps a task from stopping one that works',
    stopperID: 'task-2',
    facts: { taskID: 'task-1', startsOn: null, isWorking: true },
    issue: 'still-working' as const,
  },
])('it $title', (row) => {
  expect(pickStopIssue(row.stopperID, row.facts)).toBe(row.issue);
});
