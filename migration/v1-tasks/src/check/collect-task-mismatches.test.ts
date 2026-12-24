import { expect, test } from 'bun:test';
import { collectTaskMismatches } from './collect-task-mismatches';
import type { StagedTask } from './collect-task-mismatches';

interface MismatchCase {
  readonly case: string;
  readonly staged: Partial<StagedTask>;
  readonly expected: readonly string[];
}

test.each<MismatchCase>([
  { case: 'a task that holds what was converted', staged: {}, expected: [] },
  {
    case: 'a task the conversion did not make',
    staged: { taskID: 'digest-2' },
    expected: [
      'task digest-2: the staged log holds a task that no v1 schedule converted to',
      'v1 task schedule digest: the staged log creates its task 0 times, where it should once',
    ],
  },
  {
    case: 'a task with other tools',
    staged: {
      clear: {
        isOngoing: false,
        definition: {
          actions: [{ name: 'notes.write', source: 'nixie' }],
          context: { persona: true, memory: false },
        },
      },
    },
    expected: ["v1 task schedule digest: its task's tools differ from the v1 schedule's"],
  },
  {
    case: 'a task that keeps its context',
    staged: {
      clear: {
        isOngoing: true,
        definition: {
          actions: [{ name: 'notes.list', source: 'nixie' }],
          context: { persona: true, memory: false },
        },
      },
    },
    expected: [
      'v1 task schedule digest: its task keeps its context, where v1 started afresh each time',
    ],
  },
  {
    case: 'a task that reads memory v1 kept from it',
    staged: {
      clear: {
        isOngoing: false,
        definition: {
          actions: [{ name: 'notes.list', source: 'nixie' }],
          context: { persona: true, memory: true },
        },
      },
    },
    expected: ['v1 task schedule digest: its task reads another persona or memory than v1 gave it'],
  },
  {
    case: 'a task at another time',
    staged: {
      waits: [
        {
          on: 'time.repeats',
          match: {
            schedule: {
              repeat: { frequency: 'daily', at: ['08:30'] },
              zone: 'Australia/Sydney',
              catchUp: 'once',
            },
          },
        },
      ],
    },
    expected: [
      'v1 task schedule digest: its task waits for something else than the converted v1 schedule',
    ],
  },
  {
    case: 'a task that waits for nothing',
    staged: { waits: [] },
    expected: [
      'v1 task schedule digest: its task waits for something else than the converted v1 schedule',
    ],
  },
  {
    case: 'a task counting from another time',
    staged: { afterMs: 2000 },
    expected: [
      'v1 task schedule digest: its task counts its times from another one than v1 last handled the schedule at',
    ],
  },
])('it checks $case', (row) => {
  const wait = {
    on: 'time.repeats',
    match: {
      schedule: {
        repeat: { frequency: 'daily', at: ['07:30'] },
        zone: 'Australia/Sydney',
        catchUp: 'once',
      },
    },
  } as const;

  const mismatches = collectTaskMismatches(
    new Map([
      [
        'digest-1',
        {
          definitionID: 'digest',
          actions: ['notes.list'],
          isOngoing: false,
          context: { persona: true, memory: false },
          wait,
          afterMs: 1000,
          v1TaskID: 'digest-1',
        },
      ],
    ]),
    [
      {
        taskID: 'digest-1',
        clear: {
          isOngoing: false,
          definition: {
            actions: [{ name: 'notes.list', source: 'nixie' }],
            context: { persona: true, memory: false },
          },
        },
        waits: [wait],
        afterMs: 1000,
        ...row.staged,
      },
    ],
  );

  expect(mismatches.map((one) => `${one.what}: ${one.detail}`)).toStrictEqual([...row.expected]);
});

test("it reports a task that doesn't keep the v1 task's ID", () => {
  const wait = { on: 'time.at', match: { at: 5000 } } as const;

  const mismatches = collectTaskMismatches(
    new Map([
      [
        'minted-1',
        {
          definitionID: 'dentist',
          actions: [],
          isOngoing: false,
          context: { persona: true, memory: false },
          wait,
          afterMs: 1000,
          v1TaskID: 'dentist-1',
        },
      ],
    ]),
    [
      {
        taskID: 'minted-1',
        clear: {
          isOngoing: false,
          definition: { actions: [], context: { persona: true, memory: false } },
        },
        waits: [wait],
        afterMs: null,
      },
    ],
  );

  expect(mismatches).toStrictEqual([
    {
      what: 'v1 task schedule dentist',
      detail: "its task doesn't keep the ID of the v1 task it ran as",
    },
  ]);
});

test('it reports a converted task the staged log creates twice', () => {
  const wait = { on: 'time.at', match: { at: 5000 } } as const;

  const task = {
    taskID: 'dentist-1',
    clear: {
      isOngoing: false,
      definition: { actions: [], context: { persona: true, memory: false } },
    },
    waits: [wait],
    afterMs: null,
  };

  const mismatches = collectTaskMismatches(
    new Map([
      [
        'dentist-1',
        {
          definitionID: 'dentist',
          actions: [],
          isOngoing: false,
          context: { persona: true, memory: false },
          wait,
          afterMs: 1000,
          v1TaskID: null,
        },
      ],
    ]),
    [task, task],
  );

  expect(mismatches).toStrictEqual([
    {
      what: 'v1 task schedule dentist',
      detail: 'the staged log creates its task 2 times, where it should once',
    },
  ]);
});
