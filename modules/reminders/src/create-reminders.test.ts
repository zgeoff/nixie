import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import type { Policy, SubjectID } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildTimerBench } from '@heynixie/timers/test-utils';
import invariant from 'tiny-invariant';
import { createReminders } from './create-reminders.ts';
import { reminderIDInput } from './inputs/reminder-id-input.ts';
import { buildBenchFeature } from './test-utils/build-bench-feature.ts';
import type { BenchReply } from './test-utils/build-bench-feature.ts';

interface SetInput {
  readonly text: string;
  readonly dueAtMs: number;
}

interface SetReminder {
  readonly reminderID: SubjectID<'reminders.reminder'>;
  readonly occurrenceID: string;
  readonly dueAtMs: number;
}

async function setupTest() {
  const bench = buildBenchFeature();
  const timing = buildTimerBench(() => testHost);

  const remind = createReminders({
    deliver: (wired, item) => bench.receive(wired, bench.reply, item),
    readZone: () => 'Australia/Sydney',
    seesAll: (actor) => actor.id === 'owner',
  });

  const helper = { id: 'helper', label: 'Helper' };
  const judged: { readonly operation: string; readonly undoable: boolean }[] = [];

  const policy: Policy = (_wired, input) => {
    judged.push({ operation: input.operation, undoable: input.impact.undoable });

    return Promise.resolve({ kind: 'allow', reason: { text: 'the test policy', credits: [] } });
  };

  const testHost = await startTestHost({
    features: [remind.feature, bench.feature],
    services: [timing.service],
    actors: [{ id: 'owner', label: 'Owner' }, helper],
    policy,
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const owner = testHost.capability();

  const helperCapability = testHost.host.capability(helper, [
    'reminders.set',
    'reminders.list',
    'reminders.cancel',
  ]);

  return {
    clock: testHost.clock,
    owner,
    helper: helperCapability,

    // Whether the policy saw each call of the operation as a change that can be undone.
    readJudgedUndoable: (operation: string) => [
      ...new Set(
        judged.filter((call) => call.operation === operation).map((call) => call.undoable),
      ),
    ],
    setReminder: async (input: SetInput): Promise<SetReminder> => {
      const result = await owner.act('reminders.set', input);

      invariant(result.kind === 'done' && result.value.kind === 'set', 'the reminder was set');

      return result.value;
    },
    forget: (reminderID: SubjectID<'reminders.reminder'>) =>
      owner.act('reminders.forget', { reminderID }),
    reply: (next: BenchReply) => {
      bench.reply.next = next;
    },

    // Runs the timers worker when the reminder is next tried, and says what it did with the timer.
    fire: async (reminder: SetReminder) => {
      const key = `reminders/${reminder.occurrenceID}`;

      const timers = await timing.readTimers();

      const line = timers.find((timer) => timer.key === key);

      testHost.clock.advance(Math.max(0, (line?.nextTryAtMs ?? 0) - testHost.clock.now()));

      await timing.run();

      const tried = await timing.readTimers();

      const after = tried.find((timer) => timer.key === key);

      if (after?.state !== 'pending') {
        return { kind: 'done' };
      }

      const deferred = await testHost.readKindPayloads('timers.deferred');

      const last = deferred.at(-1);

      return {
        kind: 'retry',
        reason: last?.kind === 'present' ? last.payload['reason'] : null,
      };
    },

    // Runs the timers worker at the clock's time, as the loop would.
    runTimers: () => timing.run(),
    readAllTimers: () => timing.readTimers(),
    damageText: async () => {
      const [set] = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', 'reminders.set')
          .execute(),
      );

      invariant(set !== undefined, 'a reminder was set');

      await seedDamagedPayload(testHost.store, set.event_id);
    },
    damageEvent: async (reminderID: string, kind: string) => {
      const row = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', kind)
          .where('subject_id', '=', reminderID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedPayload(testHost.store, row.event_id);
    },

    // Lists every reminder, with how many reads the store ran for the call.
    listCounted: async () => {
      const statements = testHost.store.recordStatements();

      const result = await owner.act('reminders.list', { include: 'all' });

      const reads = statements.filter((statement) => statement.sql.startsWith('select'));

      invariant(result.kind === 'done', 'the owner can list reminders');

      return { listed: result.value, reads: reads.length };
    },
    readReminders: async () => {
      const result = await owner.act('reminders.list', { include: 'all' });

      invariant(result.kind === 'done', 'the owner can list reminders');

      return result.value;
    },
    readStoreText: () => Buffer.from(testHost.store.readBytes()).toString('latin1'),
    describeCancel: (reminderID: SubjectID<'reminders.reminder'>) =>
      testHost.read(remind.feature, (tx) =>
        Promise.resolve(remind.feature.operations['reminders.cancel'].describe({ reminderID }, tx)),
      ),
    describeForget: (reminderID: SubjectID<'reminders.reminder'>) =>
      testHost.read(remind.feature, (tx) =>
        Promise.resolve(remind.feature.operations['reminders.forget'].describe({ reminderID }, tx)),
      ),
    describeReschedule: (reminderID: SubjectID<'reminders.reminder'>, dueAtMs: number) =>
      testHost.read(remind.feature, (tx) =>
        Promise.resolve(
          remind.feature.operations['reminders.reschedule'].describe({ reminderID, dueAtMs }, tx),
        ),
      ),
    describeList: (include: 'upcoming' | 'all') =>
      testHost.read(remind.feature, (tx) =>
        Promise.resolve(remind.feature.operations['reminders.list'].describe({ include }, tx)),
      ),
    readTimers: async () => {
      const timers = await timing.readTimers();

      return timers.filter((timer) => timer.state === 'pending');
    },
    readMessages: () => testHost.read(bench.feature, (tx) => bench.readMessages(tx)),
  };
}

test('it sets a reminder and arms one timer keyed by its occurrence, carrying only IDs', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: t0 + 60_000 });
  const timers = await ctx.readTimers();

  expect(timers).toStrictEqual([
    {
      key: `reminders/${set.occurrenceID}`,
      dueAtMs: t0 + 60_000,
      nextTryAtMs: t0 + 60_000,
      attempts: 0,
      state: 'pending',
    },
  ]);
});

test('it delivers a due reminder into the receiver with its text and the reminder as source', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: t0 + 60_000 });

  ctx.clock.advance(60_000);

  const result = await ctx.fire(set);
  const messages = await ctx.readMessages();
  const listed = await ctx.readReminders();

  expect(result).toStrictEqual({ kind: 'done' });

  expect(messages).toStrictEqual([
    { key: set.occurrenceID, text: 'Water the ferns', sourceID: set.reminderID },
  ]);

  expect(listed).toStrictEqual([
    {
      reminderID: set.reminderID,
      occurrenceID: set.occurrenceID,
      ownerID: 'owner',
      text: 'Water the ferns',
      dueAtMs: t0 + 60_000,
      state: 'delivered',
      attempts: 1,
      lastReason: null,
      receipt: `message ${set.occurrenceID}`,
      createdAtMs: t0,
      settledAtMs: t0 + 60_000,
    },
  ]);
});

test('it sets no next timer once a reminder fires, so a reminder comes once', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: t0 + 60_000 });

  ctx.clock.advance(60_000);

  await ctx.runTimers();

  ctx.clock.advance(7 * 86_400_000);

  await ctx.runTimers();

  const timers = await ctx.readAllTimers();
  const messages = await ctx.readMessages();

  expect({ timers, messages: messages.length }).toStrictEqual({
    timers: [
      {
        key: `reminders/${set.occurrenceID}`,
        dueAtMs: t0 + 60_000,
        nextTryAtMs: t0 + 60_000,
        attempts: 1,
        state: 'fired',
      },
    ],
    messages: 1,
  });
});

test('it tells the receiver when a reminder that comes more than a minute late was set for', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: t0 + 60_000 });

  ctx.clock.advance(60_000 + 2 * 3_600_000);

  await ctx.runTimers();

  const messages = await ctx.readMessages();

  expect(messages).toStrictEqual([
    {
      key: set.occurrenceID,
      text: 'Water the ferns\n\nIt was set for Wed 16 Dec, 20:01, Sydney, and fired 2 h late.',
      sourceID: set.reminderID,
    },
  ]);
});

test('it adds nothing to a reminder that comes a minute late', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  await ctx.setReminder({ text: 'Water the ferns', dueAtMs: t0 + 60_000 });

  ctx.clock.advance(120_000);

  await ctx.runTimers();

  const messages = await ctx.readMessages();

  expect(messages.map((message) => message.text)).toStrictEqual(['Water the ferns']);
});

test('it refuses a repeating reminder and arms nothing', async () => {
  const ctx = await setupTest();

  const input: unknown = { text: 'Stretch', dueAtMs: ctx.clock.now() + 60_000, repeat: 'daily' };

  const result = await ctx.owner.actByName('reminders.set', input);
  const timers = await ctx.readTimers();

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: [],
        message:
          'repeating reminders are not supported yet; drop repeat and set a one-time reminder',
        code: 'unrecognized_keys',
      },
    ],
  });

  expect(timers).toStrictEqual([]);
});

test('it refuses a reminder with blank text, so the receiver never gets one', async () => {
  const ctx = await setupTest();

  const result = await ctx.owner.act('reminders.set', {
    text: '  ',
    dueAtMs: ctx.clock.now() + 60_000,
  });

  const timers = await ctx.readTimers();

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [
      { path: ['text'], message: 'set text to the words the reminder should say', code: 'custom' },
    ],
  });

  expect(timers).toStrictEqual([]);
});

test.each([
  ['now', 0],
  ['a second ago', -1000],
])('it refuses a reminder due %s with in-the-past and arms nothing', async (_name, offsetMs) => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const result = await ctx.owner.act('reminders.set', { text: 'Stretch', dueAtMs: t0 + offsetMs });
  const timers = await ctx.readTimers();

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'in-the-past', nowMs: t0 },
  });

  expect(timers).toStrictEqual([]);
});

test('it stops delivery on cancel and keeps the text and history', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Book the dentist', dueAtMs: t0 + 60_000 });
  const result = await ctx.owner.act('reminders.cancel', { reminderID: set.reminderID });
  const timers = await ctx.readTimers();
  const listed = await ctx.readReminders();

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'cancelled' },
    sources: expect.any(Array),
  });

  expect(timers).toStrictEqual([]);

  expect(listed).toStrictEqual([
    expect.objectContaining({ text: 'Book the dentist', state: 'cancelled', settledAtMs: t0 }),
  ]);
});

test('it offers a cancel to the rules as a change that cannot be undone, and a set and a reschedule as ones that can', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Book the dentist', dueAtMs: t0 + 60_000 });

  await ctx.owner.act('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: t0 + 120_000,
  });

  await ctx.owner.act('reminders.cancel', { reminderID: set.reminderID });

  expect({
    set: ctx.readJudgedUndoable('reminders.set'),
    reschedule: ctx.readJudgedUndoable('reminders.reschedule'),
    cancel: ctx.readJudgedUndoable('reminders.cancel'),
  }).toStrictEqual({ set: [true], reschedule: [true], cancel: [false] });
});

test('it leaves a cancelled reminder out of the upcoming list', async () => {
  const ctx = await setupTest();

  const set = await ctx.setReminder({
    text: 'Book the dentist',
    dueAtMs: ctx.clock.now() + 60_000,
  });

  await ctx.owner.act('reminders.cancel', { reminderID: set.reminderID });

  const result = await ctx.owner.act('reminders.list', {});

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [],
    sources: [],
  });
});

test('it answers cancel with delivered for a reminder already delivered', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Feed the cat', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx.fire(set);

  const result = await ctx.owner.act('reminders.cancel', { reminderID: set.reminderID });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'delivered' },
  });
});

test('it answers a second cancel with already-cancelled', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Feed the cat', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx.owner.act('reminders.cancel', { reminderID: set.reminderID });

  const result = await ctx.owner.act('reminders.cancel', { reminderID: set.reminderID });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'already-cancelled' },
  });
});

test('it moves the due time on reschedule and keeps the occurrence key', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Call the vet', dueAtMs: t0 + 60_000 });

  await ctx.owner.act('reminders.reschedule', { reminderID: set.reminderID, dueAtMs: t0 + 90_000 });

  const timers = await ctx.readTimers();

  expect(timers).toStrictEqual([
    expect.objectContaining({
      key: `reminders/${set.occurrenceID}`,
      dueAtMs: t0 + 90_000,
      state: 'pending',
    }),
  ]);
});

test('it refuses a reschedule to now and keeps the old time', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Call the vet', dueAtMs: t0 + 60_000 });

  const result = await ctx.owner.act('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: t0,
  });

  const timers = await ctx.readTimers();

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'in-the-past', nowMs: t0 },
  });

  expect(timers).toStrictEqual([expect.objectContaining({ dueAtMs: t0 + 60_000 })]);
});

test('it never brings back a delivered reminder on reschedule', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Call the vet', dueAtMs: t0 + 60_000 });

  await ctx.fire(set);

  const result = await ctx.owner.act('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: t0 + 90_000,
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'delivered' },
  });
});

test('it never brings back a cancelled reminder on reschedule', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Call the vet', dueAtMs: t0 + 60_000 });

  await ctx.owner.act('reminders.cancel', { reminderID: set.reminderID });

  const result = await ctx.owner.act('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: t0 + 90_000,
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'cancelled' },
  });
});

test('it shows a waiting reminder with the reason and rolls back what the receiver wrote', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  ctx.reply({ kind: 'wait', reason: 'the owner is in a call' });

  const result = await ctx.fire(set);
  const messages = await ctx.readMessages();
  const listed = await ctx.readReminders();

  expect(result).toStrictEqual({ kind: 'retry', reason: 'the receiver asked to wait' });
  expect(messages).toStrictEqual([]);

  expect(listed).toStrictEqual([
    expect.objectContaining({
      state: 'waiting',
      attempts: 1,
      lastReason: 'the owner is in a call',
    }),
  ]);
});

test('it posts once when the receiver accepts after asking to wait', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  ctx.reply({ kind: 'wait', reason: 'the owner is in a call' });

  await ctx.fire(set);

  ctx.reply({ kind: 'accept' });

  await ctx.fire(set);

  const messages = await ctx.readMessages();
  const listed = await ctx.readReminders();

  expect(messages).toStrictEqual([
    { key: set.occurrenceID, text: 'Water the ferns', sourceID: set.reminderID },
  ]);

  expect(listed).toStrictEqual([
    expect.objectContaining({ state: 'delivered', attempts: 2, lastReason: null }),
  ]);
});

test('it rolls back a receiver that throws after writing and shows the reminder failing', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  ctx.reply({ kind: 'throw', error: 'the conversation is closed' });

  const result = await ctx.fire(set);
  const messages = await ctx.readMessages();
  const listed = await ctx.readReminders();

  expect(result).toStrictEqual({ kind: 'retry', reason: expect.any(String) });
  expect(messages).toStrictEqual([]);

  expect(listed).toStrictEqual([
    expect.objectContaining({
      state: 'failing',
      attempts: 1,
      lastReason: 'Error: the conversation is closed',
    }),
  ]);
});

test('it keeps retrying a failing reminder with no cap', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  ctx.reply({ kind: 'throw', error: 'the conversation is closed' });

  for (let attempt = 1; attempt < 12; attempt += 1) {
    await ctx.fire(set);
  }

  const result = await ctx.fire(set);

  expect(result).toStrictEqual({ kind: 'retry', reason: expect.any(String) });
});

test('it lets the owner recover a failing reminder with reschedule', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: t0 + 60_000 });

  ctx.reply({ kind: 'throw', error: 'the conversation is closed' });

  await ctx.fire(set);

  const result = await ctx.owner.act('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: t0 + 120_000,
  });

  const listed = await ctx.readReminders();

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: expect.objectContaining({ dueAtMs: t0 + 120_000 }),
    sources: expect.any(Array),
  });

  expect(listed).toStrictEqual([
    expect.objectContaining({ state: 'scheduled', dueAtMs: t0 + 120_000 }),
  ]);
});

test('it lets the owner stop a failing reminder with cancel, and a late try delivers nothing', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  ctx.reply({ kind: 'throw', error: 'the conversation is closed' });

  await ctx.fire(set);
  await ctx.owner.act('reminders.cancel', { reminderID: set.reminderID });

  ctx.reply({ kind: 'accept' });

  const result = await ctx.fire(set);
  const messages = await ctx.readMessages();

  expect(result).toStrictEqual({ kind: 'done' });
  expect(messages).toStrictEqual([]);
});

test('it shows an actor that is not the owner only its own reminders', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  await ctx.setReminder({ text: 'Water the ferns', dueAtMs: t0 + 60_000 });
  await ctx.helper.act('reminders.set', { text: 'Check the post', dueAtMs: t0 + 60_000 });

  const result = await ctx.helper.act('reminders.list', {});

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [expect.objectContaining({ ownerID: 'helper', text: 'Check the post' })],
    sources: expect.any(Array),
  });
});

test('it answers not-found when an actor that is not the owner cancels the owner reminder', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });
  const result = await ctx.helper.act('reminders.cancel', { reminderID: set.reminderID });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-found' },
  });
});

test('it fails the list, naming the reminder, when a reminder text event is damaged', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx.damageText();

  const result = await ctx.owner.act('reminders.list', { include: 'all' });

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: expect.stringContaining(set.reminderID),
  });
});

test('it lists 3 reminders, with a reason and a receipt, in as many reads as 1', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  await ctx.setReminder({ text: 'Water the ferns', dueAtMs: t0 + 180_000 });

  const one = await ctx.listCounted();
  const waiting = await ctx.setReminder({ text: 'Tune the cello', dueAtMs: t0 + 120_000 });
  const delivered = await ctx.setReminder({ text: 'Repot the lemon', dueAtMs: t0 + 60_000 });

  ctx.reply({ kind: 'accept' });

  await ctx.fire(delivered);

  ctx.reply({ kind: 'wait', reason: 'the inbox is shut' });

  await ctx.fire(waiting);

  const three = await ctx.listCounted();

  expect({
    listed: three.listed.map((view) => [view.text, view.state, view.lastReason, view.receipt]),
    reads: three.reads,
  }).toStrictEqual({
    listed: [
      ['Repot the lemon', 'delivered', null, `message ${delivered.occurrenceID}`],
      ['Tune the cello', 'waiting', 'the inbox is shut', null],
      ['Water the ferns', 'scheduled', null, null],
    ],
    reads: one.reads,
  });
});

test('it fails the list on the first reminder it cannot read, whichever of its events is damaged', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const first = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: t0 + 60_000 });
  const second = await ctx.setReminder({ text: 'Tune the cello', dueAtMs: t0 + 120_000 });

  await ctx.fire(first);
  await ctx.damageEvent(second.reminderID, 'reminders.set');
  await ctx.damageEvent(first.reminderID, 'reminders.delivered');

  const result = await ctx.owner.act('reminders.list', { include: 'all' });

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: expect.stringContaining(`reminder ${first.reminderID} has an unreadable receipt`),
  });
});

test('it records a failing delivery and offers nothing when a reminder text event is damaged', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx.damageText();

  const result = await ctx.fire(set);
  const messages = await ctx.readMessages();

  expect(result).toStrictEqual({ kind: 'retry', reason: expect.any(String) });
  expect(messages).toStrictEqual([]);
});

test('it keeps reminder text, wait reasons and error text out of the store bytes, and reads them back through list', async () => {
  const ctx = await setupTest();

  const set = await ctx.setReminder({
    text: 'Repot the lemon tree',
    dueAtMs: ctx.clock.now() + 60_000,
  });

  ctx.reply({ kind: 'wait', reason: 'the owner is tuning the cello' });

  await ctx.fire(set);

  ctx.reply({ kind: 'throw', error: 'the inbox is full of marmalade' });

  await ctx.fire(set);

  const storeText = ctx.readStoreText();

  const listed = await ctx.readReminders();

  expect(storeText).not.toContain('Repot the lemon tree');
  expect(storeText).not.toContain('tuning the cello');
  expect(storeText).not.toContain('full of marmalade');

  expect(listed).toStrictEqual([
    expect.objectContaining({
      text: 'Repot the lemon tree',
      state: 'failing',
      lastReason: 'Error: the inbox is full of marmalade',
    }),
  ]);
});

test('it keeps the receipt from the receiver out of the store bytes, and reads it back through list', async () => {
  const ctx = await setupTest();

  const set = await ctx.setReminder({
    text: 'Repot the lemon tree',
    dueAtMs: ctx.clock.now() + 60_000,
  });

  await ctx.fire(set);

  const storeText = ctx.readStoreText();

  const listed = await ctx.readReminders();

  expect(storeText).not.toContain(`message ${set.occurrenceID}`);

  expect(listed).toStrictEqual([
    expect.objectContaining({ receipt: `message ${set.occurrenceID}` }),
  ]);
});

test.each([0, -1])('it refuses a reminder due at %d ms with in-the-past', async (dueAtMs) => {
  const ctx = await setupTest();
  const result = await ctx.owner.act('reminders.set', { text: 'Stretch', dueAtMs });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'in-the-past', nowMs: ctx.clock.now() },
  });
});

test('it refuses a reschedule to 0 ms with in-the-past', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Call the vet', dueAtMs: ctx.clock.now() + 60_000 });

  const result = await ctx.owner.act('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: 0,
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'in-the-past', nowMs: ctx.clock.now() },
  });
});

test('it describes a cancel for an approval with the reminder words, due time and state', async () => {
  const ctx = await setupTest();

  const set = await ctx.setReminder({
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T10:00:00.000Z'),
  });

  const description = await ctx.describeCancel(set.reminderID);

  expect(description).toStrictEqual({
    sentence: 'Cancel a reminder',
    fields: [
      { label: 'Reminder', value: 'Water the ferns' },
      { label: 'Due', value: '2026-12-16T10:00:00.000Z' },
      { label: 'State', value: 'scheduled' },
    ],
  });
});

test('it describes a forget for an approval with the reminder words, due time and state', async () => {
  const ctx = await setupTest();

  const set = await ctx.setReminder({
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T10:00:00.000Z'),
  });

  const description = await ctx.describeForget(set.reminderID);

  expect(description).toStrictEqual({
    sentence: 'Forget a reminder',
    fields: [
      { label: 'Reminder', value: 'Water the ferns' },
      { label: 'Due', value: '2026-12-16T10:00:00.000Z' },
      { label: 'State', value: 'scheduled' },
    ],
  });
});

test('it describes a reschedule with the reminder and an editable new time', async () => {
  const ctx = await setupTest();

  const set = await ctx.setReminder({
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T10:00:00.000Z'),
  });

  const description = await ctx.describeReschedule(
    set.reminderID,
    Date.parse('2026-12-16T11:30:00.000Z'),
  );

  expect(description).toStrictEqual({
    sentence: 'Move a reminder',
    fields: [
      { label: 'Reminder', value: 'Water the ferns' },
      { label: 'Due', value: '2026-12-16T10:00:00.000Z' },
      { label: 'State', value: 'scheduled' },
      {
        label: 'New time',
        value: '2026-12-16T11:30:00.000Z',
        edit: { path: ['dueAtMs'], kind: 'time' },
      },
    ],
  });
});

test('it describes a reminder it cannot find as gone', async () => {
  const ctx = await setupTest();

  const unknown = reminderIDInput.parse({ reminderID: 'a-reminder-nobody-set' });

  const description = await ctx.describeCancel(unknown.reminderID);

  expect(description).toStrictEqual({
    sentence: 'Cancel a reminder',
    fields: [{ label: 'Reminder', value: 'gone, or not yours to see' }],
  });
});

test.each([
  ['all', 'List every reminder'],
  ['upcoming', 'List upcoming reminders'],
] as const)(
  'it describes a list of %s reminders as changing nothing',
  async (include, sentence) => {
    const ctx = await setupTest();
    const description = await ctx.describeList(include);

    expect(description).toStrictEqual({ sentence, fields: [], approvingChangesNothing: true });
  },
);

test('it erases a waiting reminder and its timer when the owner forgets it, and keeps the others', async () => {
  const ctx = await setupTest();

  const kept = await ctx.setReminder({
    text: 'Book the village hall',
    dueAtMs: ctx.clock.now() + 120_000,
  });

  const set = await ctx.setReminder({
    text: 'Return the borrowed ladder',
    dueAtMs: ctx.clock.now() + 60_000,
  });

  ctx.reply({ kind: 'wait', reason: 'the neighbour is away until Sunday' });

  await ctx.fire(set);

  const forgotten = await ctx.forget(set.reminderID);
  const timers = await ctx.readTimers();
  const listed = await ctx.readReminders();

  expect(forgotten).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'forgotten' },
    sources: [],
  });

  expect(timers).toMatchObject([{ key: `reminders/${kept.occurrenceID}` }]);
  expect(listed).toMatchObject([{ reminderID: kept.reminderID }]);
});

test('it delivers nothing when the timer of a forgotten reminder still fires', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx.forget(set.reminderID);

  ctx.clock.advance(60_000);

  const result = await ctx.fire(set);
  const messages = await ctx.readMessages();

  expect(result).toStrictEqual({ kind: 'done' });
  expect(messages).toStrictEqual([]);
});

test('it erases the message a delivered reminder posted when the owner forgets it', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  ctx.clock.advance(60_000);

  await ctx.fire(set);
  await ctx.forget(set.reminderID);

  const messages = await ctx.readMessages();

  expect(messages).toStrictEqual([]);
});

test('it answers a second forget with not-found', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx.forget(set.reminderID);

  const again = await ctx.forget(set.reminderID);

  expect(again).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-found' },
  });
});

test('it names the set reminder and the timer it set as the sources of the set result', async () => {
  const ctx = await setupTest();

  const result = await ctx.owner.act('reminders.set', {
    text: 'Water the ferns',
    dueAtMs: ctx.clock.now() + 60_000,
  });

  invariant(result.kind === 'done' && result.value.kind === 'set', 'the reminder was set');

  expect(result.sources).toStrictEqual([
    { type: 'reminders.reminder', id: result.value.reminderID },
    { type: 'timers.timer', id: `reminders/${result.value.occurrenceID}` },
  ]);
});

test('it names each listed reminder as a source of the list result', async () => {
  const ctx = await setupTest();

  const first = await ctx.setReminder({
    text: 'Water the ferns',
    dueAtMs: ctx.clock.now() + 60_000,
  });

  const second = await ctx.setReminder({
    text: 'Feed the cat',
    dueAtMs: ctx.clock.now() + 120_000,
  });

  const result = await ctx.owner.act('reminders.list', { include: 'all' });

  invariant(result.kind === 'done', 'the owner can list reminders');

  expect(result.sources).toStrictEqual([
    { type: 'reminders.reminder', id: first.reminderID },
    { type: 'reminders.reminder', id: second.reminderID },
  ]);
});
