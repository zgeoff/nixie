import { expect, test } from 'bun:test';
import { buildChangeInput } from './build-change-input.ts';
import type { TaskDraft } from './build-task-draft.ts';
import { buildTaskDraft } from './build-task-draft.ts';
import { buildMockWholeTask } from './test-utils/build-mock-whole-task.ts';

function setupTest() {
  const task = buildMockWholeTask({
    when: { on: 'time.repeats', match: { every: 'day' } },
    actions: ['notebook'],
    limits: { turns: 5, dollars: null, uses: { notebook_write: 2 } },
    model: 'Quick',
  });

  return {
    build: (edits: Partial<TaskDraft>) =>
      buildChangeInput(task, { ...buildTaskDraft(task), ...edits }),
  };
}

test('it shows a list with nothing in it apart from no list', () => {
  const draft = buildTaskDraft(buildMockWholeTask({ actions: [], skills: null }));

  expect([draft.actions, draft.skills]).toStrictEqual(['nothing', '']);
});

test('it changes nothing when you edit nothing', () => {
  const ctx = setupTest();

  expect(ctx.build({})).toStrictEqual({ kind: 'nothing' });
});

test.each<{ edits: Partial<TaskDraft>; fields: object }>([
  { edits: { brief: ' Mist the moss. ' }, fields: { brief: 'Mist the moss.' } },
  { edits: { startsOn: '' }, fields: { when: null } },
  {
    edits: { match: '{ "every": "week" }' },
    fields: { when: { on: 'time.repeats', match: { every: 'week' } } },
  },
  { edits: { actions: '' }, fields: { actions: null } },
  { edits: { actions: ' nothing ' }, fields: { actions: [] } },
  { edits: { actions: 'notebook\n\n shed_dig ' }, fields: { actions: ['notebook', 'shed_dig'] } },
  {
    edits: { places: 'address sam@shop.example\n' },
    fields: { places: ['address sam@shop.example'] },
  },
  { edits: { turns: '', dollars: '1.5' }, fields: { limits: { turns: null, dollars: 1.5 } } },
  { edits: { uses: '' }, fields: { limits: { uses: null } } },
  { edits: { uses: 'shed_dig: 3' }, fields: { limits: { uses: { shed_dig: 3 } } } },
  { edits: { model: ' ' }, fields: { model: null } },
  { edits: { skills: 'pruning' }, fields: { skills: ['pruning'] } },
  { edits: { accounts: 'post' }, fields: { accounts: ['post'] } },
  { edits: { hasMemory: false }, fields: { context: { persona: true, memory: false } } },
  { edits: { hasOwnNotes: true, report: 'none' }, fields: { ownNotes: true, report: 'none' } },
])('it sends only what you edited: $fields', (row) => {
  const ctx = setupTest();

  expect(ctx.build(row.edits)).toStrictEqual({
    kind: 'change',
    input: { taskID: 'task-1', ...row.fields },
  });
});

test.each<{ edits: Partial<TaskDraft>; sentence: string }>([
  { edits: { match: '{' }, sentence: 'What the trigger matches must be JSON, such as {}.' },
  {
    edits: { turns: '1.5' },
    sentence: 'A limit is a number above 0, or nothing. Turns have no decimals.',
  },
  {
    edits: { uses: 'shed_dig 3' },
    sentence: 'Write each cap on a line of its own, such as notebook_write: 5.',
  },
])('it says what is wrong with $edits', (row) => {
  const ctx = setupTest();

  expect(ctx.build(row.edits)).toStrictEqual({ kind: 'wrong', sentence: row.sentence });
});
