import { expect, test } from 'bun:test';
import { buildMockWriteCaller } from './build-mock-write-caller';

test('it builds a default write caller', () => {
  expect(buildMockWriteCaller()).toStrictEqual({
    origin: 'conversation',
    thread: 'conversation',
    stepSources: ['owner'],
    taskID: 'conversation',
    runID: 'conversation',
    model: expect.toStartWith('claude-'),
  });
});

test('it applies overrides on top of the defaults', () => {
  expect(
    buildMockWriteCaller({ origin: 'task', thread: 'task-3', model: 'model-a' }),
  ).toStrictEqual({
    origin: 'task',
    isSelfNoteOnly: false,
    thread: 'task-3',
    stepSources: ['owner'],
    taskID: 'conversation',
    runID: 'conversation',
    model: 'model-a',
  });
});

test('it builds a task caller that reaches the tool only through its self-note grant when told to', () => {
  expect(buildMockWriteCaller({ origin: 'task', isSelfNoteOnly: true })).toMatchObject({
    origin: 'task',
    isSelfNoteOnly: true,
  });
});
