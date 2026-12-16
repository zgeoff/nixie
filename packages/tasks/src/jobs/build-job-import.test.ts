import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildJobImport } from './build-job-import.ts';

test('it schedules an imported job on its old task, armed for the first slot after its last', () => {
  expect(
    buildJobImport({
      jobID: 'job-1',
      taskID: 'task-old',
      name: 'Morning digest',
      brief: 'Sum up the overnight mail.',
      tools: ['notes_list'],
      trigger: {
        schedule: { every: 'day', at: '07:30', zone: 'Australia/Sydney', catchUp: 'once' },
      },
      afterMs: Date.parse('2026-03-02T07:30:00+11:00'),
      ownerZone: null,
    }),
  ).toStrictEqual({
    kind: 'planned',
    scheduled: {
      kind: 'tasks.scheduled',
      subject: { type: 'task-job', id: 'job-1' },
      open: {
        taskID: 'task-old',
        nameDigest: 'imported:job-1:name',
        briefDigest: 'imported:job-1:brief',
        tools: ['notes_list'],
        trigger: {
          schedule: { every: 'day', at: '07:30', zone: 'Australia/Sydney', catchUp: 'once' },
        },
        afterMs: Date.parse('2026-03-02T07:30:00+11:00'),
        armed: {
          key: expect.stringMatching(/^tasks\//u),
          dueAtMs: Date.parse('2026-03-03T07:30:00+11:00'),
        },
      },
      payload: { name: 'Morning digest', brief: 'Sum up the overnight mail.' },
    },
    timer: {
      key: expect.stringMatching(/^tasks\//u),
      topic: 'tasks',
      dueAtMs: Date.parse('2026-03-03T07:30:00+11:00'),
      payload: { jobID: 'job-1' },
    },
  });
});

test('it reads a repeat in the owner zone it is given', () => {
  const imported = buildJobImport({
    jobID: 'job-1',
    taskID: 'task-old',
    name: 'Weekly review',
    brief: 'Review the week.',
    tools: [],
    trigger: {
      schedule: {
        repeat: { frequency: 'weekly', byDay: ['mon'], at: ['09:00'] },
        zone: 'owner',
        catchUp: 'skip',
      },
    },
    afterMs: Date.parse('2026-03-02T08:00:00+11:00'),
    ownerZone: 'Australia/Sydney',
  });

  invariant(imported.kind === 'planned', 'the owner-zone schedule plans');

  expect(imported.timer?.dueAtMs).toBe(Date.parse('2026-03-02T09:00:00+11:00'));
});

test('it imports a one-shot whose time has passed its last slot as spent, with no timer', () => {
  const imported = buildJobImport({
    jobID: 'job-1',
    taskID: 'task-old',
    name: 'Once',
    brief: 'Do it once.',
    tools: [],
    trigger: { at: '2026-03-01T09:00:00+11:00' },
    afterMs: Date.parse('2026-03-01T09:00:00+11:00'),
    ownerZone: null,
  });

  expect(imported).toMatchObject({
    kind: 'planned',
    scheduled: { open: { armed: { key: null, dueAtMs: null } } },
    timer: null,
  });
});

test.each([
  [
    'a schedule in the owner zone with no owner zone',
    { schedule: { every: 'day', at: '07:30', zone: 'owner', catchUp: 'once' } },
  ],
  ['a trigger of an unknown shape', { cron: '0 7 * * *' }],
])('it refuses %s', (_name, trigger) => {
  expect(
    buildJobImport({
      jobID: 'job-1',
      taskID: 'task-old',
      name: 'Digest',
      brief: 'Sum up.',
      tools: [],
      trigger,
      afterMs: 0,
      ownerZone: null,
    }),
  ).toStrictEqual({ kind: 'invalid', issue: expect.any(String) });
});
