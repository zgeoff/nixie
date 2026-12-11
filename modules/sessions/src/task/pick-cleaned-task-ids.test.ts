import { expect, test } from 'bun:test';
import { isGuestPurged, pickCleanedTaskIDs } from './pick-cleaned-task-ids';

test('it picks only the tasks that read memory for a forgotten memory item or a destroyed moment', () => {
  expect(
    pickCleanedTaskIDs(
      [
        {
          taskID: 'tide-tables',
          setup: {
            kind: 'started',
            runner: 'sandbox',
            startedBy: 'conversation',
            report: 'wake',
            options: {
              model: null,
              profile: null,
              persona: 'default',
              memory: 'read',
              tools: ['task.list', 'task.message'],
              report: 'wake',
              limits: { turns: 25, dollars: 2 },
            },
            limits: { turns: 25, dollars: 2 },
          },
        },
        {
          taskID: 'moon-phases',
          setup: {
            kind: 'started',
            runner: 'sandbox',
            startedBy: 'conversation',
            report: 'wake',
            options: {
              model: null,
              profile: null,
              persona: 'none',
              memory: 'none',
              tools: ['task.list', 'task.message'],
              report: 'wake',
              limits: { turns: 25, dollars: 2 },
            },
            limits: { turns: 25, dollars: 2 },
          },
        },
        {
          taskID: 'moved-message',
          setup: {
            kind: 'started',
            runner: 'sandbox',
            startedBy: 'owner',
            report: null,
            options: null,
            limits: null,
          },
        },
        { taskID: 'the-conversation', setup: { kind: 'fixed' } },
        { taskID: 'gone', setup: null },
      ],
      false,
    ),
  ).toStrictEqual(['tide-tables']);
});

test.each([
  ['a forgotten memory item', false],
  ['a forgotten record', true],
] as const)(
  'it picks the task of a definition for %s, whatever its versions set for memory',
  (_title, isRecord) => {
    expect(
      pickCleanedTaskIDs(
        [
          {
            taskID: 'water-tomatoes',
            setup: { kind: 'definition', definitionID: 'water-the-tomatoes', definitionHash: 'h1' },
          },
          {
            taskID: 'spent-errand',
            setup: { kind: 'definition', definitionID: 'spent-errand', definitionHash: null },
          },
        ],
        isRecord,
      ),
    ).toStrictEqual(['water-tomatoes', 'spent-errand']);
  },
);

test.each([
  [0, false],
  [1, true],
])('it purges the guest of a task with %i sandboxes: %s', (count, isPurged) => {
  expect(isGuestPurged(count)).toBe(isPurged);
});

test.each([
  ['a forgotten memory item', false, ['reef-census']],
  ['a forgotten record', true, ['kelp-survey', 'reef-census', 'dune-count']],
] as const)('it picks the right tasks for %s', (_title, isRecord, expected) => {
  const names = ['kelp-survey', 'reef-census', 'dune-count'];

  const candidates = (['none', 'read', 'none'] as const).map((memory, index) => ({
    taskID: names[index] ?? 'extra',
    setup: {
      kind: 'started' as const,
      runner: 'sandbox',
      startedBy: 'conversation',
      report: 'wake' as const,
      options: {
        model: null,
        profile: null,
        persona: 'default' as const,
        memory,
        tools: ['task.list', 'task.message'],
        report: 'wake' as const,
        limits: { turns: 25, dollars: 2 },
      },
      limits: { turns: 25, dollars: 2 },
    },
  }));

  expect(pickCleanedTaskIDs(candidates, isRecord)).toStrictEqual(expected);
});

test('it picks no task whose setup is fixed or missing for a forgotten record', () => {
  expect(
    pickCleanedTaskIDs(
      [
        { taskID: 'the-conversation', setup: { kind: 'fixed' } },
        { taskID: 'gone', setup: null },
        {
          taskID: 'moved-message',
          setup: {
            kind: 'started',
            runner: 'sandbox',
            startedBy: 'owner',
            report: null,
            options: null,
            limits: null,
          },
        },
      ],
      true,
    ),
  ).toStrictEqual(['moved-message']);
});

test.each([
  ['a task that lists a notebook tool', ['task.list', 'notebook.find'], ['reef-census']],
  ['a task that lists no notebook tool', ['task.list', 'task.message'], []],
] as const)(
  'it picks %s for a forgotten note, whatever it reads of memory',
  (_title, tools, expected) => {
    const picked = pickCleanedTaskIDs(
      [
        {
          taskID: 'reef-census',
          setup: {
            kind: 'started',
            runner: 'sandbox',
            startedBy: 'conversation',
            report: 'wake',
            options: {
              model: null,
              profile: null,
              persona: 'default',
              memory: 'read',
              tools: [...tools],
              report: 'wake',
              limits: { turns: 25, dollars: 2 },
            },
            limits: { turns: 25, dollars: 2 },
          },
        },
      ],
      false,
      true,
    );

    expect(picked).toStrictEqual(expected);
  },
);

test('it picks the task of a definition for a forgotten note', () => {
  const picked = pickCleanedTaskIDs(
    [
      {
        taskID: 'water-tomatoes',
        setup: { kind: 'definition', definitionID: 'water-the-tomatoes', definitionHash: 'h1' },
      },
    ],
    false,
    true,
  );

  expect(picked).toStrictEqual(['water-tomatoes']);
});
