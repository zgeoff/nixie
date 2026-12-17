import { expect, test } from 'bun:test';
import type { Mismatch } from '@heynixie/v1-import/extension';
import { collectJobMismatches } from './collect-job-mismatches';

interface MismatchCase {
  readonly case: string;
  readonly jobID: string;
  readonly tools: readonly string[];
  readonly at: string;
  readonly afterMs: number;
  readonly taskID: string;
  readonly expected: Mismatch[];
}

test.each<MismatchCase>([
  {
    case: 'a job that holds what was converted',
    jobID: 'job-1',
    tools: ['notes_list'],
    at: '07:30',
    afterMs: 1000,
    taskID: 'digest-1',
    expected: [],
  },
  {
    case: 'a job the conversion did not make',
    jobID: 'job-2',
    tools: ['notes_list'],
    at: '07:30',
    afterMs: 1000,
    taskID: 'digest-1',
    expected: [
      {
        what: 'tasks job job-2',
        detail: 'the staged log schedules a job that no v1 schedule converted to',
      },
      {
        what: 'v1 task schedule digest',
        detail: 'the staged log schedules its job 0 times, where it should once',
      },
    ],
  },
  {
    case: 'a job with other tools',
    jobID: 'job-1',
    tools: ['notes_write'],
    at: '07:30',
    afterMs: 1000,
    taskID: 'digest-1',
    expected: [
      { what: 'v1 task schedule digest', detail: "its job's tools differ from the v1 schedule's" },
    ],
  },
  {
    case: 'a job at another time',
    jobID: 'job-1',
    tools: ['notes_list'],
    at: '08:30',
    afterMs: 1000,
    taskID: 'digest-1',
    expected: [
      {
        what: 'v1 task schedule digest',
        detail: "its job's trigger differs from the converted v1 schedule",
      },
    ],
  },
  {
    case: 'a job counting from another time',
    jobID: 'job-1',
    tools: ['notes_list'],
    at: '07:30',
    afterMs: 2000,
    taskID: 'digest-1',
    expected: [
      {
        what: 'v1 task schedule digest',
        detail: 'its job counts its slots from another time than v1 last handled the schedule',
      },
    ],
  },
  {
    case: "a job whose task doesn't keep the v1 task's ID",
    jobID: 'job-1',
    tools: ['notes_list'],
    at: '07:30',
    afterMs: 1000,
    taskID: 'minted-1',
    expected: [
      {
        what: 'v1 task schedule digest',
        detail: "its job's task doesn't keep the ID of the v1 task it ran as",
      },
    ],
  },
])('it checks $case', (row) => {
  const mismatches = collectJobMismatches(
    new Map([
      [
        'job-1',
        {
          definitionID: 'digest',
          tools: ['notes_list'],
          trigger: {
            schedule: {
              repeat: { frequency: 'daily', at: ['07:30'] },
              zone: 'Australia/Sydney',
              catchUp: 'once',
            },
          },
          afterMs: 1000,
          taskID: 'digest-1',
        },
      ],
    ]),
    [
      {
        jobID: row.jobID,
        clear: {
          tools: row.tools,
          afterMs: row.afterMs,
          taskID: row.taskID,
          trigger: {
            schedule: {
              repeat: { frequency: 'daily', interval: 1, at: [row.at] },
              zone: 'Australia/Sydney',
              catchUp: 'once',
            },
          },
        },
      },
    ],
  );

  expect(mismatches).toStrictEqual(row.expected);
});

test('it reports a converted job the staged log schedules twice', () => {
  const clear = {
    tools: [],
    trigger: { at: '2026-03-03T09:00:00+11:00' },
    afterMs: 1000,
    taskID: null,
  };

  const mismatches = collectJobMismatches(
    new Map([
      [
        'job-1',
        {
          definitionID: 'dentist',
          tools: [],
          trigger: { at: '2026-03-03T09:00:00+11:00' },
          afterMs: 1000,
          taskID: null,
        },
      ],
    ]),
    [
      { jobID: 'job-1', clear },
      { jobID: 'job-1', clear },
    ],
  );

  expect(mismatches).toStrictEqual([
    {
      what: 'v1 task schedule dentist',
      detail: 'the staged log schedules its job 2 times, where it should once',
    },
  ]);
});
