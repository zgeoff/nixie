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
          model: 'heron',
          skills: ['tides'],
          accounts: [{ type: 'google.account', id: 'work' }],
          report: 'next-turn',
          ownNotes: false,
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
          model: 'heron',
          skills: ['tides'],
          accounts: [{ type: 'google.account', id: 'work' }],
          report: 'next-turn',
          ownNotes: false,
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
          model: 'heron',
          skills: ['tides'],
          accounts: [{ type: 'google.account', id: 'work' }],
          report: 'next-turn',
          ownNotes: false,
        },
      },
    },
    expected: ['v1 task schedule digest: its task reads another persona or memory than v1 gave it'],
  },
  ...(
    [
      [
        'a task on another model',
        { model: null },
        'its task runs on another model than the conversion gave it',
      ],
      [
        'a task with other skills',
        { skills: [] },
        'its task holds other skills than the conversion gave it',
      ],
      [
        'a task with another account',
        { accounts: [{ type: 'google.account', id: 'home' }] },
        'its task holds other accounts than the conversion gave it',
      ],
      [
        'a task that wakes the conversation',
        { report: 'wake' },
        'its task reports in another way than in v1',
      ],
      [
        "a task that writes the assistant's own notes",
        { ownNotes: true },
        "its task may write the assistant's own notes where v1 did not let it, or the other way round",
      ],
    ] as const
  ).map(([title, changed, detail]) => ({
    case: title,
    staged: {
      clear: {
        isOngoing: false,
        definition: {
          actions: [{ name: 'notes.list', source: 'nixie' }],
          context: { persona: true, memory: false },
          model: 'heron',
          skills: ['tides'],
          accounts: [{ type: 'google.account', id: 'work' }],
          report: 'next-turn',
          ownNotes: false,
          ...changed,
        },
      },
    },
    expected: [`v1 task schedule digest: ${detail}`],
  })),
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
          model: 'heron',
          skills: ['tides'],
          accounts: ['work'],
          report: 'next-turn',
          hasOwnNotes: false,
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
            model: 'heron',
            skills: ['tides'],
            accounts: [{ type: 'google.account', id: 'work' }],
            report: 'next-turn',
            ownNotes: false,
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

test("it refuses when the distribution gives a task another ID than v1's", () => {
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
          model: null,
          skills: [],
          accounts: null,
          report: 'next-turn',
          hasOwnNotes: false,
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
          definition: {
            actions: [],
            context: { persona: true, memory: false },
            model: null,
            skills: [],
            report: 'next-turn',
            ownNotes: false,
          },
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
      definition: {
        actions: [],
        context: { persona: true, memory: false },
        model: null,
        skills: [],
        report: 'next-turn',
        ownNotes: false,
      },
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
          model: null,
          skills: [],
          accounts: null,
          report: 'next-turn',
          hasOwnNotes: false,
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
