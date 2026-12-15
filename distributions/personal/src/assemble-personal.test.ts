import { expect, expectTypeOf, test } from 'bun:test';
import type { Decision, Space, Store } from '@heynixie/core';
import { evaluate } from '@heynixie/evaluator';
import { fakeClock, openMemoryStore } from '@heynixie/fixtures';
import type { Note } from '@heynixie/notebook';
import { note } from '@heynixie/notebook';
import { reminder } from '@heynixie/reminders';
import { assemblePersonal } from './assemble-personal.ts';

async function setupTest(rules: Record<string, Decision>) {
  const store = await openMemoryStore();

  const clock = fakeClock('2030-04-01T08:00:00Z');

  const decisions = new Map(Object.entries(rules));

  const reminderSpace = store.space('reminders');
  const reminderWrites: string[] = [];

  const countedSpace: Space = {
    ...reminderSpace,
    putOnce: (key, value) => {
      reminderWrites.push(key);

      return reminderSpace.putOnce(key, value);
    },
  };

  const spaces = new Map([['reminders', countedSpace]]);

  const countedStore: Store = {
    space: (name) => spaces.get(name) ?? store.space(name),
    close: () => store.close(),
  };

  const app = assemblePersonal({
    store: countedStore,
    clock,
    policy: (attempt) => decisions.get(attempt.operation) ?? 'deny',
  });

  return {
    app,
    clock,
    decisions,
    caller: app.forActor({ id: 'actor-test', role: 'owner' }),
    guest: app.forActor({ id: 'actor-guest', role: 'guest' }, ['notebook.search']),
    readHeldID: () => app.owner.pending()[0]?.id ?? 'nothing-held',
    putNote: (value: Note) => store.space('notes').put(value),
    readNotes: () => store.space('notes').list(note),
    readReminders: () => store.space('reminders').list(reminder),
    readReminderWrites: () => [...reminderWrites],
  };
}

test('it schedules a reminder for the matching note and returns its ID with two receipts', async () => {
  const ctx = await setupTest({ 'notebook.search': 'allow', 'reminders.set': 'allow' });

  await ctx.putNote({ id: 'note-pear', title: 'Prune the pear trees', tag: 'orchard' });
  await ctx.putNote({ id: 'note-kettle', title: 'Descale the kettle', tag: 'kitchen' });

  const run = await ctx.caller.run(async (api) => {
    const [first] = await api.notebook.search({ tag: 'orchard' });

    return first === undefined
      ? []
      : await api.reminders.set({ text: first.title, at: '2030-04-08T09:00:00Z' });
  });

  expect(run).toStrictEqual({
    kind: 'done',
    result: { id: run.steps[1]?.id ?? 'no-step' },
    steps: [
      {
        runId: expect.any(String),
        id: expect.any(String),
        operation: 'notebook.search',
        input: { tag: 'orchard' },
        outcome: 'done',
        reason: expect.any(String),
      },
      {
        runId: expect.any(String),
        id: expect.any(String),
        operation: 'reminders.set',
        input: { text: 'Prune the pear trees', at: '2030-04-08T09:00:00Z' },
        outcome: 'done',
        reason: expect.any(String),
      },
    ],
  });
});

test('it stores the reminder under the ID the run returned', async () => {
  const ctx = await setupTest({ 'notebook.search': 'allow', 'reminders.set': 'allow' });

  await ctx.putNote({ id: 'note-pear', title: 'Prune the pear trees', tag: 'orchard' });

  const run = await ctx.caller.run(async (api) => {
    const [first] = await api.notebook.search({ tag: 'orchard' });

    return first === undefined
      ? []
      : await api.reminders.set({ text: first.title, at: '2030-04-08T09:00:00Z' });
  });

  const stored = await ctx.readReminders();

  expect(stored).toStrictEqual([
    { id: run.steps[1]?.id ?? 'no-step', text: 'Prune the pear trees', at: '2030-04-08T09:00:00Z' },
  ]);
});

test('it writes no reminder when no note has the tag', async () => {
  const ctx = await setupTest({ 'notebook.search': 'allow', 'reminders.set': 'allow' });

  await ctx.putNote({ id: 'note-kettle', title: 'Descale the kettle', tag: 'kitchen' });

  const run = await ctx.caller.run(async (api) => {
    const [first] = await api.notebook.search({ tag: 'orchard' });

    return first === undefined
      ? []
      : await api.reminders.set({ text: first.title, at: '2030-04-08T09:00:00Z' });
  });

  const stored = await ctx.readReminders();

  expect(run).toStrictEqual({
    kind: 'done',
    result: [],
    steps: [
      {
        runId: expect.any(String),
        id: expect.any(String),
        operation: 'notebook.search',
        input: { tag: 'orchard' },
        outcome: 'done',
        reason: expect.any(String),
      },
    ],
  });

  expect(stored).toStrictEqual([]);
});

test('it returns signatures and examples from describe with one receipt per lookup', async () => {
  const ctx = await setupTest({});

  const run = await ctx.caller.run(async (api) => {
    const notes = await api.describe('notebook');
    const tasks = await api.describe('reminders');

    return [notes, tasks];
  });

  expect(run).toStrictEqual({
    kind: 'done',
    result: [
      {
        feature: 'notebook',
        summary: 'Find and save notes',
        operations: [
          {
            name: 'search',
            signature: expect.stringContaining('tag: string'),
            help: 'Find notes by tag',
            example: { tag: 'orchard' },
          },
          {
            name: 'save',
            signature: expect.stringContaining('title: string'),
            help: 'Save a note in the inbox',
            example: { title: 'Inspect seedlings' },
          },
        ],
      },
      {
        feature: 'reminders',
        summary: 'Schedule a reminder',
        operations: [
          {
            name: 'set',
            signature: expect.stringContaining('at: string'),
            help: expect.stringContaining('reminder'),
            example: { text: 'Inspect seedlings', at: '2030-04-08T09:00:00Z' },
          },
        ],
      },
    ],
    steps: [
      expect.objectContaining({ operation: 'describe', outcome: 'done' }),
      expect.objectContaining({ operation: 'describe', outcome: 'done' }),
    ],
  });
});

test('it fails and stops a run whose input is missing the tag the types require', async () => {
  const ctx = await setupTest({ 'notebook.search': 'allow', 'notebook.save': 'allow' });

  const run = await ctx.caller.run(async (api) => {
    const search: unknown = api.notebook.search;

    if (typeof search === 'function') {
      await Reflect.apply(search, undefined, [{}]);
    }

    return await api.notebook.save({ title: 'Never saved' });
  });

  const notes = await ctx.readNotes();

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.any(String),
    steps: [
      expect.objectContaining({
        operation: 'notebook.search',
        input: {},
        outcome: 'failed',
        reason: expect.stringContaining('invalid input'),
      }),
    ],
  });

  expect(notes).toStrictEqual([]);
});

test('it fails and stops a run that guesses an operation the distribution lacks', async () => {
  const ctx = await setupTest({ 'purchasing.buy': 'allow' });

  const run = await ctx.caller.run(async (api) => {
    const purchasing: unknown = Reflect.get(api, 'purchasing');
    const buy: unknown = typeof purchasing === 'object' ? Reflect.get(purchasing ?? {}, 'buy') : 0;

    return typeof buy === 'function' ? await Reflect.apply(buy, undefined, [{}]) : 'no buy';
  });

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.any(String),
    steps: [expect.objectContaining({ operation: 'purchasing.buy', outcome: 'failed' })],
  });
});

test('it refuses later calls in a stopped run even when the program catches the error', async () => {
  const ctx = await setupTest({ 'notebook.search': 'allow', 'notebook.save': 'allow' });

  const run = await ctx.caller.run(async (api) => {
    const search: unknown = api.notebook.search;

    if (typeof search === 'function') {
      await Promise.allSettled([Reflect.apply(search, undefined, [{ tag: 7 }])]);
    }

    return await api.notebook.save({ title: 'Saved after a caught failure' });
  });

  const notes = await ctx.readNotes();

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.any(String),
    steps: [expect.objectContaining({ operation: 'notebook.search', outcome: 'failed' })],
  });

  expect(notes).toStrictEqual([]);
});

test('it fails a reminder for a time that has passed even when policy allows it', async () => {
  const ctx = await setupTest({ 'reminders.set': 'allow' });

  const run = await ctx.caller.run(
    async (api) => await api.reminders.set({ text: 'Too late', at: '2030-03-31T09:00:00Z' }),
  );

  const stored = await ctx.readReminders();

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.any(String),
    steps: [
      expect.objectContaining({
        operation: 'reminders.set',
        outcome: 'failed',
        reason: expect.stringContaining('reminder time has passed'),
      }),
    ],
  });

  expect(stored).toStrictEqual([]);
});

test('it refuses an operation outside the caller list', async () => {
  const ctx = await setupTest({ 'notebook.search': 'allow', 'reminders.set': 'allow' });

  const run = await ctx.guest.run(
    async (api) => await api.reminders.set({ text: 'Hidden', at: '2030-04-08T09:00:00Z' }),
  );

  const stored = await ctx.readReminders();

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.any(String),
    steps: [expect.objectContaining({ operation: 'reminders.set', outcome: 'failed' })],
  });

  expect(stored).toStrictEqual([]);
});

test('it refuses another operation of a feature the caller can partly see', async () => {
  const ctx = await setupTest({ 'notebook.search': 'allow', 'notebook.save': 'allow' });
  const run = await ctx.guest.run(async (api) => await api.notebook.save({ title: 'Hidden' }));
  const notes = await ctx.readNotes();

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.any(String),
    steps: [expect.objectContaining({ operation: 'notebook.save', outcome: 'failed' })],
  });

  expect(notes).toStrictEqual([]);
});

test('it describes only the operations in the caller list', async () => {
  const ctx = await setupTest({});
  const run = await ctx.guest.run(async (api) => await api.describe('notebook'));

  expect(run).toStrictEqual({
    kind: 'done',
    result: {
      feature: 'notebook',
      summary: 'Find and save notes',
      operations: [
        {
          name: 'search',
          signature: expect.any(String),
          help: 'Find notes by tag',
          example: { tag: 'orchard' },
        },
      ],
    },
    steps: [expect.objectContaining({ operation: 'describe', outcome: 'done' })],
  });
});

test('it fails describe for a feature outside the caller list', async () => {
  const ctx = await setupTest({});
  const run = await ctx.guest.run(async (api) => await api.describe('reminders'));

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.any(String),
    steps: [expect.objectContaining({ operation: 'describe', outcome: 'failed' })],
  });
});

test('it lists only the operations in the caller list in the index', async () => {
  const ctx = await setupTest({});

  const index = ctx.guest.execute.index;

  expect(index).toStrictEqual([
    { feature: 'notebook', summary: 'Find and save notes', operations: ['search'] },
  ]);
});

test('it records a denial and writes nothing when policy denies the reminder', async () => {
  const ctx = await setupTest({ 'notebook.search': 'allow', 'reminders.set': 'deny' });

  await ctx.putNote({ id: 'note-pear', title: 'Prune the pear trees', tag: 'orchard' });

  const run = await ctx.caller.run(async (api) => {
    const [first] = await api.notebook.search({ tag: 'orchard' });

    return await api.reminders.set({ text: first?.title ?? 'none', at: '2030-04-08T09:00:00Z' });
  });

  const stored = await ctx.readReminders();

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: expect.any(String),
    steps: [
      expect.objectContaining({ operation: 'notebook.search', outcome: 'done' }),
      expect.objectContaining({ operation: 'reminders.set', outcome: 'denied' }),
    ],
  });

  expect(stored).toStrictEqual([]);
});

test('it keeps full results in the activity record and none in the run receipts', async () => {
  const ctx = await setupTest({ 'notebook.search': 'allow' });

  await ctx.putNote({ id: 'note-pear', title: 'Prune the pear trees', tag: 'orchard' });

  const run = await ctx.caller.run(async (api) => {
    await api.notebook.search({ tag: 'orchard' });

    return 'searched';
  });

  const activity = ctx.app.owner.activity({ runId: run.steps[0]?.runId ?? 'no-run' });

  expect(activity).toStrictEqual([
    {
      runId: run.steps[0]?.runId ?? 'no-run',
      id: run.steps[0]?.id ?? 'no-step',
      operation: 'notebook.search',
      input: { tag: 'orchard' },
      outcome: 'done',
      reason: expect.any(String),
      actor: 'actor-test',
      at: expect.any(String),
      result: [{ id: 'note-pear', title: 'Prune the pear trees', tag: 'orchard' }],
    },
  ]);

  expect(run.steps[0]).not.toHaveProperty('result');
});

test('it holds the reminder and never reaches the save after it', async () => {
  const ctx = await setupTest({ 'notebook.save': 'allow', 'reminders.set': 'ask' });

  const run = await ctx.caller.run(async (api) => {
    const saved = await api.notebook.save({ title: 'Inspect seedlings' });

    await api.reminders.set({ text: saved.title, at: '2030-04-08T09:00:00Z' });

    return await api.notebook.save({ title: 'Reminder scheduled' });
  });

  const notes = await ctx.readNotes();

  expect(run).toStrictEqual({
    kind: 'held',
    steps: [
      expect.objectContaining({ operation: 'notebook.save', outcome: 'done' }),
      expect.objectContaining({ operation: 'reminders.set', outcome: 'held' }),
    ],
    pending: {
      runId: expect.any(String),
      id: expect.any(String),
      operation: 'reminders.set',
      input: { text: 'Inspect seedlings', at: '2030-04-08T09:00:00Z' },
    },
  });

  expect(notes).toStrictEqual([
    { id: expect.any(String), title: 'Inspect seedlings', tag: 'inbox' },
  ]);
});

test('it writes no reminder while the reminder is held', async () => {
  const ctx = await setupTest({ 'notebook.save': 'allow', 'reminders.set': 'ask' });

  await ctx.caller.run(async (api) => {
    const saved = await api.notebook.save({ title: 'Inspect seedlings' });

    return await api.reminders.set({ text: saved.title, at: '2030-04-08T09:00:00Z' });
  });

  const stored = await ctx.readReminders();

  expect(stored).toStrictEqual([]);
});

test('it runs the held reminder once under the same step ID when the owner approves', async () => {
  const ctx = await setupTest({ 'notebook.save': 'allow', 'reminders.set': 'ask' });

  await ctx.caller.run(async (api) => {
    const saved = await api.notebook.save({ title: 'Inspect seedlings' });

    await api.reminders.set({ text: saved.title, at: '2030-04-08T09:00:00Z' });

    return await api.notebook.save({ title: 'Reminder scheduled' });
  });

  const stepID = ctx.readHeldID();

  const answer = await ctx.app.owner.answer(stepID, 'approve');
  const stored = await ctx.readReminders();

  expect(answer).toStrictEqual({
    kind: 'settled',
    receipt: {
      runId: expect.any(String),
      id: stepID,
      operation: 'reminders.set',
      input: { text: 'Inspect seedlings', at: '2030-04-08T09:00:00Z' },
      outcome: 'done',
      reason: expect.any(String),
    },
  });

  expect(stored).toStrictEqual([
    { id: stepID, text: 'Inspect seedlings', at: '2030-04-08T09:00:00Z' },
  ]);
});

test('it never resumes the program after approval', async () => {
  const ctx = await setupTest({ 'notebook.save': 'allow', 'reminders.set': 'ask' });

  await ctx.caller.run(async (api) => {
    const saved = await api.notebook.save({ title: 'Inspect seedlings' });

    await api.reminders.set({ text: saved.title, at: '2030-04-08T09:00:00Z' });

    return await api.notebook.save({ title: 'Reminder scheduled' });
  });

  await ctx.app.owner.answer(ctx.readHeldID(), 'approve');

  const notes = await ctx.readNotes();

  expect(notes).toStrictEqual([
    { id: expect.any(String), title: 'Inspect seedlings', tag: 'inbox' },
  ]);
});

test('it reports a second answer as already settled and runs the reminder only once', async () => {
  const ctx = await setupTest({ 'reminders.set': 'ask' });

  const run = await ctx.caller.run(
    async (api) => await api.reminders.set({ text: 'Water the beds', at: '2030-04-08T09:00:00Z' }),
  );

  const stepID = ctx.readHeldID();

  await ctx.app.owner.answer(stepID, 'approve');

  const answer = await ctx.app.owner.answer(stepID, 'approve');

  const activity = ctx.app.owner.activity({ runId: run.steps[0]?.runId ?? 'no-run' });
  const writes = ctx.readReminderWrites();

  expect(answer).toStrictEqual({
    kind: 'already-settled',
    receipt: expect.objectContaining({ id: stepID, outcome: 'done' }),
  });

  expect(activity).toStrictEqual([
    expect.objectContaining({ id: stepID, outcome: 'held' }),
    expect.objectContaining({ id: stepID, outcome: 'done' }),
  ]);

  expect(writes).toStrictEqual([stepID]);
});

test('it skips the held reminder when the owner denies it', async () => {
  const ctx = await setupTest({ 'reminders.set': 'ask' });

  await ctx.caller.run(
    async (api) => await api.reminders.set({ text: 'Water the beds', at: '2030-04-08T09:00:00Z' }),
  );

  const stepID = ctx.readHeldID();

  const answer = await ctx.app.owner.answer(stepID, 'deny');
  const stored = await ctx.readReminders();

  expect(answer).toStrictEqual({
    kind: 'settled',
    receipt: expect.objectContaining({ id: stepID, outcome: 'denied' }),
  });

  expect(stored).toStrictEqual([]);
});

test('it skips an approved reminder whose time passed while it was held', async () => {
  const ctx = await setupTest({ 'reminders.set': 'ask' });

  await ctx.caller.run(
    async (api) => await api.reminders.set({ text: 'Water the beds', at: '2030-04-08T09:00:00Z' }),
  );

  const stepID = ctx.readHeldID();

  ctx.clock.set('2030-04-09T00:00:00Z');

  const answer = await ctx.app.owner.answer(stepID, 'approve');
  const stored = await ctx.readReminders();

  expect(answer).toStrictEqual({
    kind: 'settled',
    receipt: expect.objectContaining({
      id: stepID,
      outcome: 'failed',
      reason: expect.stringContaining('reminder time has passed'),
    }),
  });

  expect(stored).toStrictEqual([]);
});

test('it denies an approved reminder when policy changed to deny while it was held', async () => {
  const ctx = await setupTest({ 'reminders.set': 'ask' });

  await ctx.caller.run(
    async (api) => await api.reminders.set({ text: 'Water the beds', at: '2030-04-08T09:00:00Z' }),
  );

  const stepID = ctx.readHeldID();

  ctx.decisions.set('reminders.set', 'deny');

  const answer = await ctx.app.owner.answer(stepID, 'approve');
  const stored = await ctx.readReminders();

  expect(answer).toStrictEqual({
    kind: 'settled',
    receipt: expect.objectContaining({ id: stepID, outcome: 'denied' }),
  });

  expect(stored).toStrictEqual([]);
});

test('it answers unknown for a step ID that was never held', async () => {
  const ctx = await setupTest({});
  const answer = await ctx.app.owner.answer('step-never-held', 'approve');

  expect(answer).toStrictEqual({ kind: 'unknown' });
});

test('it stops a model program at the step limit with the host reason and a receipt per step', async () => {
  const store = await openMemoryStore();

  const app = assemblePersonal({
    store,
    clock: fakeClock('2030-04-01T08:00:00Z'),
    policy: () => 'allow',
    evaluate,
  });

  const code = Array.from({ length: 21 }, () => 'await api.describe("notebook")').join('\n');

  const run = await app.forActor({ id: 'assistant', role: 'member' }).execute({ code });

  expect({
    kind: run.kind,
    steps: run.steps.length,
    reason: run.kind === 'stopped' && run.reason,
  }).toStrictEqual({
    kind: 'stopped',
    steps: 20,
    reason: 'step limit',
  });
});

test('it stops a model program whose result is over the byte limit with the host reason', async () => {
  const store = await openMemoryStore();

  const notes = store.space('notes');

  const app = assemblePersonal({
    store,
    clock: fakeClock('2030-04-01T08:00:00Z'),
    policy: () => 'allow',
    evaluate,
  });

  await Promise.all(
    Array.from(
      { length: 20 },
      async (_, index) =>
        await notes.put({ id: `note-${index}`, title: 'x'.repeat(1000), tag: 'orchard' }),
    ),
  );

  const run = await app
    .forActor({ id: 'assistant', role: 'member' })
    .execute({ code: 'return await api.notebook.search({ tag: "orchard" })' });

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: 'result limit',
    steps: [expect.objectContaining({ operation: 'notebook.search', outcome: 'done' })],
  });
});

test('it records a failed step when a model program describes a feature by a number', async () => {
  const store = await openMemoryStore();

  const app = assemblePersonal({
    store,
    clock: fakeClock('2030-04-01T08:00:00Z'),
    policy: () => 'allow',
    evaluate,
  });

  const run = await app
    .forActor({ id: 'assistant', role: 'member' })
    .execute({ code: 'return await api.describe(42)' });

  expect(run).toStrictEqual({
    kind: 'stopped',
    reason: 'unknown feature 42',
    steps: [expect.objectContaining({ operation: 'describe', outcome: 'failed' })],
  });
});

type PersonalCaller = ReturnType<ReturnType<typeof assemblePersonal>['forActor']>;

type PersonalClient = Parameters<Parameters<PersonalCaller['run']>[0]>[0];

type SearchInput = Parameters<PersonalClient['notebook']['search']>[0];

test('it types a notebook search as returning notes', () => {
  expectTypeOf<ReturnType<PersonalClient['notebook']['search']>>().toEqualTypeOf<Promise<Note[]>>();
});

test('it refuses a notebook search with no tag', () => {
  expectTypeOf<SearchInput>().toEqualTypeOf<{ tag: string }>();
  expectTypeOf<Record<string, never>>().not.toExtend<SearchInput>();
});

test('it types a reminder as returning only its ID', () => {
  expectTypeOf<ReturnType<PersonalClient['reminders']['set']>>().toEqualTypeOf<
    Promise<{ id: string }>
  >();
});

test('it gives the personal client no purchasing feature', () => {
  expectTypeOf<PersonalClient>().not.toHaveProperty('purchasing');
});
