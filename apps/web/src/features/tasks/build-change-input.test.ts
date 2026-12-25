import { expect, test } from 'bun:test';
import { buildChangeInput } from './build-change-input.ts';
import type { TaskDraft } from './build-task-draft.ts';
import { buildTaskDraft } from './build-task-draft.ts';
import { buildMockWholeTask } from './test-utils/build-mock-whole-task.ts';

function setupTest() {
  const task = buildMockWholeTask({
    when: { on: 'time.repeats', match: { every: 'day' } },
    actions: ['notebook'],
    limits: { turns: 5, dollars: null },
    model: 'Quick',
    skills: ['grafting'],
  });

  return {
    build: (edits: Partial<TaskDraft>) =>
      buildChangeInput(task, { ...buildTaskDraft(task), ...edits }),
  };
}

test.each([
  { actions: [], text: 'nothing' },
  { actions: null, text: '' },
])('it tells no tool apart from every tool: $text', (row) => {
  const draft = buildTaskDraft(buildMockWholeTask({ actions: row.actions }));

  expect(draft.actions).toBe(row.text);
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
  { edits: { model: ' ' }, fields: { model: null } },
  { edits: { skills: '' }, fields: { skills: [] } },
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
])('it says what is wrong with $edits', (row) => {
  const ctx = setupTest();

  expect(ctx.build(row.edits)).toStrictEqual({ kind: 'wrong', sentence: row.sentence });
});
