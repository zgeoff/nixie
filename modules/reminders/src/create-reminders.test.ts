import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedClear, seedDamagedPayload } from '@heynixie/events/test-utils';
import type { Policy, SubjectID } from '@heynixie/kernel';
import { forgetAndReadTraces, startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import { buildTimerBench } from '@heynixie/timers/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createReminders } from './create-reminders.ts';
import { reminderDue } from './delivery/reminder-due.ts';
import type { editReminderInput } from './inputs/edit-reminder-input.ts';
import { reminderIDInput } from './inputs/reminder-id-input.ts';
import type { setReminderInput } from './inputs/set-reminder-input.ts';

type ReminderID = SubjectID<'reminders.reminder'>;

async function setupTest() {
  // Everything a process builds as it starts, so a crash can start the next one on new parts.
  const createParts = () => {
    const bench = buildBench({});

    const timing = buildTimerBench(() => running.host, {
      readZone: () => Promise.resolve('Australia/Sydney'),
    });

    const service = threads.create({
      actorID: 'helper',
      userID: 'owner',
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: 4, tells: 'home' },
    });

    const remind = createReminders({
      threadID: 'home',
      minGapMinutes: 15,
      readZone: () => {
        ringing.onRing();

        return Promise.resolve('Australia/Sydney');
      },
    });

    return { bench, timing, service, remind };
  };

  // Runs as a reminder comes due, before anything of it commits.
  const ringing: { onRing: () => void } = { onRing: () => {} };
  const first = createParts();
  const helper = { id: 'helper', label: 'Helper' };
  const judged: { readonly operation: string; readonly undoable: boolean }[] = [];

  // The operations the user is asked about first.
  const held = new Set<string>();

  const policy: Policy = (_wired, input) => {
    judged.push({ operation: input.operation, undoable: input.impact.undoable });

    return Promise.resolve({
      kind: held.has(input.operation) ? 'ask' : 'allow',
      reason: { text: 'the test policy', credits: [] },
    });
  };

  const testHost = await startTestHost({
    features: [first.remind.feature, first.bench.feature],
    services: [first.timing.service, first.service],
    actors: [{ id: 'owner', label: 'Owner' }, helper],
    policy,

    // 20:00 on Wednesday in Sydney.
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const running = { ...first, host: testHost, owner: testHost.capability() };

  await testHost.host.writePorts((wired) =>
    first.bench.work.open(wired, { id: 'home', cause: [] }),
  );

  const helperCapability = testHost.host.capability(helper, [
    'reminders.set',
    'reminders.list',
    'reminders.cancel',
    'reminders.edit',
    'reminders.skip',
    'reminders.snooze',
  ]);

  const readSetEvent = (reminderID: string) =>
    running.host.store.withReadTransaction((tx) =>
      EVENTS_OWNER.toTables(tx)
        .selectFrom('events_log')
        .select('event_id')
        .where('kind', '=', 'reminders.set')
        .where('subject_id', '=', reminderID)
        .executeTakeFirstOrThrow(),
    );

  const list = async (after?: number) => {
    const input = after === undefined ? {} : { after };

    const result = await running.owner.act('reminders.list', input);

    invariant(result.kind === 'done', 'the user can list reminders');

    return result.value;
  };

  return {
    clock: testHost.clock,
    get owner() {
      return running.owner;
    },
    get testHost() {
      return running.host;
    },
    helper: helperCapability,
    crash: async () => {
      const next = createParts();

      const host = await running.host.crash(
        [next.remind.feature, next.bench.feature],
        [next.timing.service, next.service],
      );

      Object.assign(running, next, { host, owner: host.capability() });
    },
    hold: (operation: string) => {
      held.add(operation);
    },
    countJudged: (operation: string) =>
      judged.filter((call) => call.operation === operation).length,
    readOpenCards: async () => {
      const questions = await running.owner.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      return questions.value.map((question) => ({
        operation: question.operation,
        expiresAtMs: question.expiry?.atMs ?? null,
        description: question.description.kind === 'drawn' ? question.description.value : null,
      }));
    },

    // Whether the policy saw each call of the operation as a change that can be undone.
    readJudgedUndoable: (operation: string) => [
      ...new Set(
        judged.filter((call) => call.operation === operation).map((call) => call.undoable),
      ),
    ],
    setReminder: async (input: z.input<typeof setReminderInput>) => {
      const result = await running.owner.actByName('reminders.set', input);

      invariant(result.kind === 'done', 'the reminder was set');

      return z.object(reminderIDInput.shape).parse(result.value).reminderID;
    },
    edit: (input: z.input<typeof editReminderInput>) =>
      running.owner.actByName('reminders.edit', input),
    forget: (reminderID: ReminderID) => running.owner.act('reminders.forget', { reminderID }),
    onRing: (work: () => void) => {
      ringing.onRing = work;
    },
    endThread: () =>
      running.host.host.writePorts((wired) =>
        running.bench.work.finish(wired, 'home', { leave: 'ended' }),
      ),

    // Runs the timers worker at the clock's time, as the loop would.
    runTimers: () => running.timing.run(),

    // Moves the clock to the time, and does what the timers worker would then.
    runTimersAt: async (at: string) => {
      running.host.clock.advance(Date.parse(at) - running.host.clock.now());

      await running.timing.run();
    },
    readTimers: async () => {
      const timers = await running.timing.readTimers();

      return timers.filter((timer) => timer.state === 'pending');
    },
    readLastFailure: async () => {
      const failed = await running.host.readKindPayloads('timers.failed');

      const last = failed.at(-1);

      return last?.kind === 'present' ? last.payload['error'] : null;
    },
    damageWords: async (reminderID: string) => {
      const set = await readSetEvent(reminderID);

      await seedDamagedPayload(running.host.store, set.event_id);
    },
    damageClear: async (reminderID: string) => {
      const set = await readSetEvent(reminderID);

      await seedDamagedClear(running.host.store, set.event_id);
    },
    list,

    // Every reminder over its pages, in the order they come.
    listAll: async () => {
      const pages = [await list()];

      while (pages.at(-1)?.next !== null) {
        const page = await list(pages.at(-1)?.next ?? 0);

        pages.push(page);
      }

      return pages.map((page) => page.reminders);
    },
    readStoreText: () => Buffer.from(running.host.store.readBytes()).toString('latin1'),
    describeCancel: (reminderID: ReminderID) =>
      running.host.read(running.remind.feature, (tx) =>
        Promise.resolve(
          running.remind.feature.operations['reminders.cancel'].describe({ reminderID }, tx),
        ),
      ),
    readMessages: async () => {
      const messages = await running.host.read(running.bench.feature, (tx) =>
        running.bench.work.readRecord(tx.wired, 'home', { limit: 100 }),
      );

      return messages
        .filter((message) => message.state === 'present')
        .map((message) => ({
          value: reminderDue.value.parse(message.value),
          dueAtMs: message.dueAtMs,
          wakes: message.wakesAtMs !== null,
        }));
    },
  };
}

test('it brings a daily reminder on two days, as two messages', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.runTimersAt('2026-12-16T22:00:00Z');
  await ctx.runTimersAt('2026-12-17T22:00:00Z');

  const messages = await ctx.readMessages();
  const listed = await ctx.list();

  expect(messages).toStrictEqual([
    {
      value: {
        name: 'Ferns',
        note: 'Water the ferns',
        setFor: 'Thu 17 Dec, 09:00, Sydney',
        late: null,
      },
      dueAtMs: Date.parse('2026-12-16T22:00:00Z'),
      wakes: true,
    },
    {
      value: {
        name: 'Ferns',
        note: 'Water the ferns',
        setFor: 'Fri 18 Dec, 09:00, Sydney',
        late: null,
      },
      dueAtMs: Date.parse('2026-12-17T22:00:00Z'),
      wakes: true,
    },
  ]);

  expect(listed.reminders).toStrictEqual([
    {
      reminderID: expect.any(String),
      name: 'Ferns',
      note: 'Water the ferns',
      timing: 'every day at 09:00 (Australia/Sydney)',
      state: 'scheduled',
      nextAtMs: Date.parse('2026-12-18T22:00:00Z'),
      cameAtMs: [Date.parse('2026-12-16T22:00:00Z'), Date.parse('2026-12-17T22:00:00Z')],
    },
  ]);
});

test.each([
  ['new words alone', { note: 'Water them well' }],
  [
    'the same schedule with its interval written out',
    { when: { schedule: { repeat: { frequency: 'daily', interval: 1, at: ['09:00'] } } } },
  ],
])('it keeps a skipped time skipped through an edit with %s', async (_name, change) => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.owner.act('reminders.skip', { reminderID });

  const edited = await ctx.owner.actByName('reminders.edit', { reminderID, ...change });

  expect(edited).toMatchObject({
    kind: 'done',
    value: {
      reminderID,
      timing: 'every day at 09:00 (Australia/Sydney)',
      next: ['2026-12-18T09:00+11:00', '2026-12-19T09:00+11:00', '2026-12-20T09:00+11:00'],
    },
  });
});

test('it leaves no timer and no message of a repeat forgotten between two of its times', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ladder',
    note: 'Return the borrowed ladder',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.runTimersAt('2026-12-16T22:00:00Z');

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'Return the borrowed ladder',
    forget: () => ctx.forget(reminderID),
  });

  await ctx.runTimersAt('2026-12-17T22:00:00Z');

  const timers = await ctx.readTimers();
  const messages = await ctx.readMessages();
  const listed = await ctx.list();

  expect({ after: traces.after, timers, messages, listed }).toStrictEqual({
    after: [],
    timers: [],
    messages: [],
    listed: { reminders: [], next: null },
  });
});

test('it leaves a reminder whose words cannot be read off the list, and shows the others', async () => {
  const ctx = await setupTest();

  const damaged = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const whole = await ctx.setReminder({
    name: 'Cello',
    note: 'Tune the cello',
    when: { at: Date.parse('2026-12-16T11:00:00Z') },
  });

  await ctx.damageWords(damaged);

  const listed = await ctx.list();

  expect(listed).toStrictEqual({
    reminders: [
      {
        reminderID: whole,
        name: 'Cello',
        note: 'Tune the cello',
        timing: 'once on Wed 16 Dec 2026 at 22:00 (Australia/Sydney)',
        state: 'scheduled',
        nextAtMs: Date.parse('2026-12-16T11:00:00Z'),
        cameAtMs: [],
      },
    ],
    next: null,
  });
});

test('it gives every reminder once over the pages of a long list, the one set last first', async () => {
  const ctx = await setupTest();

  const set: string[] = [];

  for (const day of [1, 2, 3]) {
    const reminderID = await ctx.setReminder({
      name: `Bed ${String(day)}`,
      note: 'x'.repeat(9000),
      when: { at: ctx.clock.now() + day * 86_400_000 },
    });

    set.push(reminderID);
  }

  const pages = await ctx.listAll();

  expect(
    pages.map((page) => page.map((reminder) => String(reminder.reminderID))),
  ).toStrictEqual<unknown>([[set[2], set[1]], [set[0]]]);
});

test('it says that a one-time reminder is an hour late when nixie was off as it came due', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  ctx.clock.advance(2 * 3_600_000);

  await ctx.crash();
  await ctx.runTimers();

  // A second round finds nothing more.
  await ctx.runTimers();

  const messages = await ctx.readMessages();

  expect(messages).toStrictEqual([
    {
      value: {
        name: 'Ferns',
        note: 'Water the ferns',
        setFor: 'Wed 16 Dec, 21:00, Sydney',
        late: '1 h',
      },
      dueAtMs: Date.parse('2026-12-16T10:00:00Z'),
      wakes: true,
    },
  ]);
});

test('it brings a one-time reminder once, and keeps it on the list for a day', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.runTimersAt('2026-12-16T10:00:00Z');

  const listed = await ctx.list();

  await ctx.runTimersAt('2026-12-17T10:00:00Z');

  const dayLater = await ctx.list();

  await ctx.runTimersAt('2026-12-17T10:00:01Z');

  const afterThat = await ctx.list();
  const messages = await ctx.readMessages();

  expect({
    listed: listed.reminders.map((reminder) => [
      reminder.state,
      reminder.nextAtMs,
      reminder.cameAtMs,
    ]),
    dayLater: dayLater.reminders.length,
    afterThat: afterThat.reminders.length,
    messages: messages.length,
  }).toStrictEqual({
    listed: [['delivered', null, [Date.parse('2026-12-16T10:00:00Z')]]],
    dayLater: 1,
    afterThat: 0,
    messages: 1,
  });
});

test('it delivers a reminder once, saying how late it is, after a crash before its delivery committed', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Porch',
    note: 'Sweep the porch',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:30:00Z') },
  });

  await ctx.runTimersAt('2026-12-16T10:00:00Z');

  const crashed = Promise.withResolvers<void>();

  ctx.onRing(() => {
    ctx.onRing(() => {});
    crashed.resolve(ctx.crash());
  });

  void ctx.runTimersAt('2026-12-16T10:30:00Z');

  await crashed.promise;

  await ctx.runTimersAt('2026-12-16T12:30:00Z');
  await ctx.runTimersAt('2026-12-17T12:30:00Z');

  const messages = await ctx.readMessages();

  expect(messages.map((message) => [message.value.note, message.value.late])).toStrictEqual([
    ['Sweep the porch', null],
    ['Water the ferns', '2 h'],
  ]);
});

test('it never delivers a reminder again after a crash right after its delivery committed', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.runTimersAt('2026-12-16T10:00:00Z');
  await ctx.crash();
  await ctx.runTimersAt('2026-12-16T12:00:00Z');

  const messages = await ctx.readMessages();

  expect(messages.map((message) => message.value.late)).toStrictEqual([null]);
});

test('it keeps only the last 3 times that a repeat came', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Stretch',
    note: 'Stand up and stretch',
    when: { schedule: { repeat: { frequency: 'hourly' } } },
  });

  await ctx.runTimersAt('2026-12-16T10:00:00Z');
  await ctx.runTimersAt('2026-12-16T11:00:00Z');
  await ctx.runTimersAt('2026-12-16T12:00:00Z');
  await ctx.runTimersAt('2026-12-16T13:00:00Z');

  const listed = await ctx.list();

  expect(listed.reminders[0]?.cameAtMs).toStrictEqual([
    Date.parse('2026-12-16T11:00:00Z'),
    Date.parse('2026-12-16T12:00:00Z'),
    Date.parse('2026-12-16T13:00:00Z'),
  ]);
});

test('it gives the time it was set for in the zone that its schedule names', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Call',
    note: 'Call the office',
    when: {
      schedule: { repeat: { frequency: 'daily', at: ['10:00'] }, zone: 'Europe/London' },
    },
  });

  await ctx.runTimersAt('2026-12-16T10:00:00Z');

  const messages = await ctx.readMessages();

  expect(messages.map((message) => message.value.setFor)).toStrictEqual([
    'Wed 16 Dec, 10:00, London',
  ]);
});

test('it brings a reminder whose words cannot be read, with none of them', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.damageWords(reminderID);
  await ctx.runTimersAt('2026-12-16T10:00:00Z');

  const messages = await ctx.readMessages();

  expect(messages.map((message) => message.value)).toStrictEqual([
    { name: null, note: null, setFor: 'Wed 16 Dec, 21:00, Sydney', late: null },
  ]);
});

test('it keeps a reminder to come, and tries again, when its thread has ended', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.endThread();
  await ctx.runTimersAt('2026-12-16T10:00:00Z');

  const listed = await ctx.list();
  const timers = await ctx.readTimers();
  const failure = await ctx.readLastFailure();

  expect({
    states: listed.reminders.map((reminder) => reminder.state),
    timers: timers.length,
    failure,
  }).toStrictEqual({
    states: ['scheduled'],
    timers: 1,
    failure: expect.stringContaining('the thread home took no reminder: ended'),
  });
});

test('it returns the time in words and the next 3 times of an hourly repeat within its hours', async () => {
  const ctx = await setupTest();

  const result = await ctx.owner.actByName('reminders.set', {
    name: 'Stretch',
    note: 'Stand up and stretch',
    when: {
      schedule: {
        repeat: { frequency: 'hourly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'] },
        hours: { from: '09:00', until: '17:00' },
      },
    },
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      reminderID: expect.any(String),
      timing: 'every hour, on weekdays between 09:00 and 17:00 (Australia/Sydney)',
      next: ['2026-12-17T09:00+11:00', '2026-12-17T10:00+11:00', '2026-12-17T11:00+11:00'],
    },
  });
});

test('it takes a repeat whose times are exactly the least time apart', async () => {
  const ctx = await setupTest();

  const result = await ctx.owner.actByName('reminders.set', {
    name: 'Kiln',
    note: 'Look at the kiln',
    when: {
      schedule: { repeat: { frequency: 'minutely', interval: 15, starts: '2026-12-17' } },
    },
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      next: ['2026-12-17T00:00+11:00', '2026-12-17T00:15+11:00', '2026-12-17T00:30+11:00'],
    },
  });
});

test('it returns the next times, and the one that a skip dropped, in the zone that the schedule names', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Call home',
    note: 'Call the family',
    when: {
      schedule: { repeat: { frequency: 'daily', at: ['18:00'] }, zone: 'Europe/Lisbon' },
    },
  });

  const skipped = await ctx.owner.act('reminders.skip', { reminderID });

  expect(skipped).toMatchObject({
    kind: 'done',
    value: {
      reminderID,
      timing: 'every day at 18:00 (Europe/Lisbon)',
      skipped: '2026-12-16T18:00+00:00',
      next: ['2026-12-17T18:00+00:00', '2026-12-18T18:00+00:00', '2026-12-19T18:00+00:00'],
    },
  });
});

test.each([
  [
    'a time that is now',
    { at: Date.parse('2026-12-16T09:00:00Z') },
    ['when', 'at'],
    'That time has already passed. Pick a time in the future.',
  ],
  [
    'a time at 0 ms',
    { at: 0 },
    ['when', 'at'],
    'That time has already passed. Pick a time in the future.',
  ],
  [
    'times closer than the least time between them',
    { schedule: { repeat: { frequency: 'minutely', interval: 5, starts: '2026-12-16' } } },
    ['when', 'schedule', 'repeat'],
    'Times must come at least 15 minutes apart, and 2 of these are closer. Widen the interval, or drop a time from at.',
  ],
  [
    'fields that never go together',
    { schedule: { repeat: { frequency: 'daily' } } },
    ['when', 'schedule', 'repeat', 'at'],
    'A daily repeat needs the times of day it comes at: add repeat.at, such as 09:00.',
  ],
  [
    'an interval with no start date',
    { schedule: { repeat: { frequency: 'weekly', interval: 2, byDay: ['mon'], at: ['09:00'] } } },
    ['when', 'schedule', 'repeat', 'starts'],
    'An interval above 1 counts from a start date: add repeat.starts, such as 2026-11-23.',
  ],
])(
  'it refuses %s at its field, asks nobody and sets nothing',
  async (_name, when, path, message) => {
    const ctx = await setupTest();

    ctx.hold('reminders.set');

    const result = await ctx.owner.actByName('reminders.set', {
      name: 'Ferns',
      note: 'Water the ferns',
      when,
    });

    const timers = await ctx.readTimers();

    expect({ result, judged: ctx.countJudged('reminders.set'), timers }).toStrictEqual({
      result: { kind: 'invalid', issues: [{ path, message }] },
      judged: 0,
      timers: [],
    });
  },
);

test.each([
  ['name', 'set name to a short name for the reminder'],
  ['note', 'set note to the words the reminder should say'],
])('it refuses a reminder with a blank %s', async (field, message) => {
  const ctx = await setupTest();

  const result = await ctx.owner.actByName('reminders.set', {
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: ctx.clock.now() + 60_000 },
    [field]: '  ',
  });

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: [field], message, isOwnMessage: true, code: 'custom' }],
  });
});

test('it moves a one-time reminder and keeps its words', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Vet',
    note: 'Call the vet',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.edit({ reminderID, when: { at: Date.parse('2026-12-16T11:00:00Z') } });
  await ctx.runTimersAt('2026-12-16T10:00:00Z');

  const tooEarly = await ctx.readMessages();

  await ctx.runTimersAt('2026-12-16T11:00:00Z');

  const messages = await ctx.readMessages();

  expect({ tooEarly, notes: messages.map((message) => message.value.note) }).toStrictEqual({
    tooEarly: [],
    notes: ['Call the vet'],
  });
});

test('it brings the edited words, and keeps the place on the list', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Vet',
    note: 'Call the vet',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.setReminder({
    name: 'Cello',
    note: 'Tune the cello',
    when: { at: Date.parse('2026-12-16T12:00:00Z') },
  });

  await ctx.edit({ reminderID, name: 'Animals' });
  await ctx.edit({ reminderID, note: 'Call the vet about the cat' });

  const listed = await ctx.list();

  await ctx.runTimersAt('2026-12-16T10:00:00Z');

  const messages = await ctx.readMessages();

  expect({
    names: listed.reminders.map((reminder) => reminder.name),
    messages: messages.map((message) => [message.value.name, message.value.note]),
  }).toStrictEqual({
    names: ['Cello', 'Animals'],
    messages: [['Animals', 'Call the vet about the cat']],
  });
});

test('it turns a one-time reminder into a repeat and back, with one timer each time', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.edit({
    reminderID,
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  const repeating = await ctx.readTimers();

  await ctx.runTimersAt('2026-12-16T22:00:00Z');
  await ctx.edit({ reminderID, when: { at: Date.parse('2026-12-17T10:00:00Z') } });

  const once = await ctx.readTimers();

  await ctx.runTimersAt('2026-12-17T10:00:00Z');
  await ctx.runTimersAt('2026-12-17T22:00:00Z');

  const messages = await ctx.readMessages();

  expect({
    repeating: repeating.map((timer) => timer.dueAtMs),
    once: once.map((timer) => timer.dueAtMs),
    came: messages.map((message) => message.dueAtMs),
  }).toStrictEqual({
    repeating: [Date.parse('2026-12-16T22:00:00Z')],
    once: [Date.parse('2026-12-17T10:00:00Z')],
    came: [Date.parse('2026-12-16T22:00:00Z'), Date.parse('2026-12-17T10:00:00Z')],
  });
});

test('it refuses an edit that names nothing to change', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Vet',
    note: 'Call the vet',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const result = await ctx.edit({ reminderID });

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: [], message: 'Pass at least one of name, note and when.' }],
  });
});

test('it refuses an edit to a time that has passed, and keeps the old one', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Vet',
    note: 'Call the vet',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const result = await ctx.edit({ reminderID, when: { at: Date.parse('2026-12-16T08:00:00Z') } });
  const timers = await ctx.readTimers();

  expect(result.kind).toBe('invalid');
  expect(timers.map((timer) => timer.dueAtMs)).toStrictEqual([Date.parse('2026-12-16T10:00:00Z')]);
});

test('it drops the next time of a repeat and brings the one after it', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  const skipped = await ctx.owner.act('reminders.skip', { reminderID });

  await ctx.runTimersAt('2026-12-16T22:00:00Z');

  const dropped = await ctx.readMessages();

  await ctx.runTimersAt('2026-12-17T22:00:00Z');

  const messages = await ctx.readMessages();

  expect({ skipped, dropped, came: messages.map((message) => message.dueAtMs) }).toMatchObject({
    skipped: {
      kind: 'done',
      value: {
        reminderID,
        timing: 'every day at 09:00 (Australia/Sydney)',
        skipped: '2026-12-17T09:00+11:00',
        next: ['2026-12-18T09:00+11:00', '2026-12-19T09:00+11:00', '2026-12-20T09:00+11:00'],
      },
    },
    dropped: [],
    came: [Date.parse('2026-12-17T22:00:00Z')],
  });
});

test('it keeps a skip and a snooze through an edit of the words alone', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.owner.act('reminders.skip', { reminderID });

  await ctx.owner.act('reminders.snooze', {
    reminderID,
    untilMs: Date.parse('2026-12-18T04:00:00Z'),
  });

  const edited = await ctx.edit({ reminderID, note: 'Water the ferns and the moss' });

  expect(edited).toMatchObject({
    kind: 'done',
    value: {
      next: ['2026-12-18T15:00+11:00', '2026-12-19T09:00+11:00', '2026-12-20T09:00+11:00'],
    },
  });
});

test('it moves the next time of a repeat, keeps the ones after it, and is on time at the new one', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  const snoozed = await ctx.owner.act('reminders.snooze', {
    reminderID,
    untilMs: Date.parse('2026-12-17T04:00:00Z'),
  });

  await ctx.runTimersAt('2026-12-16T22:00:00Z');

  const early = await ctx.readMessages();

  await ctx.runTimersAt('2026-12-17T04:00:00Z');

  const messages = await ctx.readMessages();

  expect({ snoozed, early, messages }).toMatchObject({
    snoozed: {
      kind: 'done',
      value: {
        reminderID,
        next: ['2026-12-17T15:00+11:00', '2026-12-18T09:00+11:00', '2026-12-19T09:00+11:00'],
      },
    },
    early: [],
    messages: [{ value: { setFor: 'Thu 17 Dec, 15:00, Sydney', late: null } }],
  });
});

test.each([
  ['2026-12-16T08:00:00Z', 'past', 'That time has already passed. Pick a time in the future.'],
  [
    '2026-12-16T17:00:00Z',
    'not-later',
    'The next time is 2026-12-16T18:00+00:00, and a snooze holds it until a later time. Pick a time after it.',
  ],
  [
    '2026-12-17T18:00:00Z',
    'too-far',
    'The time after the next is 2026-12-17T18:00+00:00, and a snooze must end before it. Pick an earlier time, or skip the next time instead.',
  ],
])('it refuses a snooze until %s as %s, and keeps the next time', async (until, kind, sentence) => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Call home',
    note: 'Call the family',
    when: {
      schedule: { repeat: { frequency: 'daily', at: ['18:00'] }, zone: 'Europe/Lisbon' },
    },
  });

  const result = await ctx.owner.act('reminders.snooze', {
    reminderID,
    untilMs: Date.parse(until),
  });

  const listed = await ctx.list();

  expect({ result, nextAtMs: listed.reminders[0]?.nextAtMs }).toStrictEqual<unknown>({
    result: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind, sentence },
      sentence,
    },
    nextAtMs: Date.parse('2026-12-16T18:00:00Z'),
  });
});

test.each([
  ['reminders.skip', {}],
  ['reminders.snooze', { untilMs: Date.parse('2026-12-16T11:00:00Z') }],
])('it refuses %s of a one-time reminder and says what to use', async (operation, input) => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Vet',
    note: 'Call the vet',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const result = await ctx.owner.actByName(operation, { reminderID, ...input });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'comes-once',
      sentence: 'That is a one-time reminder. Edit it to move it, or cancel it.',
    },
  });
});

test.each([
  ['reminders.edit', { note: 'Water them well' }],
  ['reminders.skip', {}],
  ['reminders.snooze', { untilMs: Date.parse('2026-12-17T04:00:00Z') }],
  ['reminders.cancel', {}],
])('it finds no reminder for %s of one whose words cannot be read', async (operation, input) => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.damageWords(reminderID);

  const result = await ctx.owner.actByName(operation, { reminderID, ...input });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test.each([
  ['reminders.edit', { note: 'Call the vet twice' }],
  ['reminders.skip', {}],
  ['reminders.snooze', { untilMs: Date.parse('2026-12-17T04:00:00Z') }],
  ['reminders.cancel', {}],
])(
  'it refuses %s of a reminder that came, was cancelled or was never set, and asks nobody',
  async (operation, input) => {
    const ctx = await setupTest();

    const came = await ctx.setReminder({
      name: 'Vet',
      note: 'Call the vet',
      when: { at: Date.parse('2026-12-16T10:00:00Z') },
    });

    const cancelled = await ctx.setReminder({
      name: 'Ferns',
      note: 'Water the ferns',
      when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
    });

    await ctx.owner.act('reminders.cancel', { reminderID: cancelled });
    await ctx.runTimersAt('2026-12-16T10:00:00Z');

    const judged = ctx.countJudged(operation);

    ctx.hold(operation);

    const ofCame = await ctx.owner.actByName(operation, { reminderID: came, ...input });
    const ofCancelled = await ctx.owner.actByName(operation, { reminderID: cancelled, ...input });
    const ofNone = await ctx.owner.actByName(operation, { reminderID: 'nobody-set-it', ...input });

    expect({
      ofCame,
      ofCancelled,
      ofNone,
      asked: ctx.countJudged(operation) - judged,
    }).toMatchObject({
      ofCame: { kind: 'refused', refusal: { kind: 'delivered' } },
      ofCancelled: { kind: 'refused', refusal: { kind: 'cancelled' } },
      ofNone: { kind: 'refused', refusal: { kind: 'not-found' } },
      asked: 0,
    });
  },
);

test('it stops a repeat on cancel, and leaves it out of the list', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  const result = await ctx.owner.act('reminders.cancel', { reminderID });

  await ctx.runTimersAt('2026-12-16T22:00:00Z');

  const messages = await ctx.readMessages();
  const timers = await ctx.readTimers();
  const listed = await ctx.list();

  expect({ result, messages, timers, listed }).toMatchObject({
    result: { kind: 'done', value: { reminderID } },
    messages: [],
    timers: [],
    listed: { reminders: [], next: null },
  });
});

test('it offers a skip, a snooze and a cancel to the rules as changes that cannot be undone, and a set and an edit as ones that can', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.edit({ reminderID, name: 'Plants' });

  await ctx.owner.act('reminders.snooze', {
    reminderID,
    untilMs: Date.parse('2026-12-17T04:00:00Z'),
  });

  await ctx.owner.act('reminders.skip', { reminderID });
  await ctx.owner.act('reminders.cancel', { reminderID });

  expect({
    set: ctx.readJudgedUndoable('reminders.set'),
    edit: ctx.readJudgedUndoable('reminders.edit'),
    snooze: ctx.readJudgedUndoable('reminders.snooze'),
    skip: ctx.readJudgedUndoable('reminders.skip'),
    cancel: ctx.readJudgedUndoable('reminders.cancel'),
  }).toStrictEqual({
    set: [true],
    edit: [true],
    snooze: [false],
    skip: [false],
    cancel: [false],
  });
});

test('it shows every caller every reminder, whoever set it', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const listed = await ctx.helper.act('reminders.list', {});
  const cancelled = await ctx.helper.act('reminders.cancel', { reminderID });

  expect({ listed, cancelled }).toMatchObject({
    listed: { kind: 'done', value: { reminders: [{ reminderID }] } },
    cancelled: { kind: 'done' },
  });
});

test('it shows the time in words and the next time on the card of a set, and lets the words change', async () => {
  const ctx = await setupTest();

  ctx.hold('reminders.set');

  await ctx.helper.actByName('reminders.set', {
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'weekly', byDay: ['fri'], at: ['08:00'] } } },
  });

  const cards = await ctx.readOpenCards();

  expect(cards).toStrictEqual([
    {
      operation: 'reminders.set',
      expiresAtMs: null,
      description: {
        sentence: 'Set a reminder',
        fields: [
          { label: 'Name', value: 'Ferns', edit: { path: ['name'], kind: 'text' } },
          { label: 'Note', value: 'Water the ferns', edit: { path: ['note'], kind: 'text' } },
          { label: 'When', value: 'every Friday at 08:00 (Australia/Sydney)' },
          { label: 'Next time', value: 'Fri 18 Dec, 08:00, Sydney' },
        ],
      },
    },
  ]);
});

test('it lets a single time change on the card of a set, which closes at that time', async () => {
  const ctx = await setupTest();

  ctx.hold('reminders.set');

  await ctx.helper.actByName('reminders.set', {
    name: 'Vet',
    note: 'Call the vet',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const cards = await ctx.readOpenCards();

  expect(cards).toStrictEqual([
    {
      operation: 'reminders.set',
      expiresAtMs: Date.parse('2026-12-16T10:00:00Z'),
      description: {
        sentence: 'Set a reminder',
        fields: [
          { label: 'Name', value: 'Vet', edit: { path: ['name'], kind: 'text' } },
          { label: 'Note', value: 'Call the vet', edit: { path: ['note'], kind: 'text' } },
          {
            label: 'When',
            value: 'once on Wed 16 Dec 2026 at 21:00 (Australia/Sydney)',
            edit: { path: ['when', 'at'], kind: 'time' },
          },
        ],
      },
    },
  ]);
});

test('it shows the reminder as an edit would leave it, and lets only what the edit names change', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  ctx.hold('reminders.edit');

  await ctx.helper.actByName('reminders.edit', { reminderID, note: 'Water them well' });

  const cards = await ctx.readOpenCards();

  expect(cards.map((card) => card.description)).toStrictEqual([
    {
      sentence: 'Edit a reminder',
      fields: [
        { label: 'Name', value: 'Ferns' },
        { label: 'Note', value: 'Water them well', edit: { path: ['note'], kind: 'text' } },
        { label: 'When', value: 'every day at 09:00 (Australia/Sydney)' },
        { label: 'Next time', value: 'Thu 17 Dec, 09:00, Sydney' },
      ],
    },
  ]);
});

test.each([
  ['written another way', { frequency: 'daily', at: ['09:00'] }],
  ['without its start date', { frequency: 'daily', at: ['09:00'], starts: '2026-12-10' }],
] as const)(
  'it shows the time after a skip on the card of an edit that passes the same schedule %s',
  async (_name, repeat) => {
    const ctx = await setupTest();

    const reminderID = await ctx.setReminder({
      name: 'Ferns',
      note: 'Water the ferns',
      when: { schedule: { repeat: { ...repeat, at: [...repeat.at] } } },
    });

    await ctx.owner.act('reminders.skip', { reminderID });

    ctx.hold('reminders.edit');

    await ctx.helper.actByName('reminders.edit', {
      reminderID,
      when: { schedule: { repeat: { frequency: 'daily', interval: 1, at: ['09:00'] } } },
    });

    const cards = await ctx.readOpenCards();

    expect(cards.map((card) => card.description?.fields.at(-1))).toStrictEqual([
      { label: 'Next time', value: 'Fri 18 Dec, 09:00, Sydney' },
    ]);
  },
);

test.each([
  ['reminders.skip', {}, '2026-12-16T22:00:00Z'],
  ['reminders.snooze', { untilMs: Date.parse('2026-12-17T04:00:00Z') }, '2026-12-16T22:00:00Z'],
])('it closes the card of %s at the time it is about', async (operation, input, expiresAt) => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  ctx.hold(operation);

  await ctx.helper.actByName(operation, { reminderID, ...input });

  const cards = await ctx.readOpenCards();

  expect(cards.map((card) => [card.operation, card.expiresAtMs])).toStrictEqual([
    [operation, Date.parse(expiresAt)],
  ]);
});

test.each([
  ['reminders.edit', { name: 'Plants' }],
  ['reminders.skip', {}],
  ['reminders.snooze', { untilMs: Date.parse('2026-12-17T04:00:00Z') }],
])('it closes the other cards about a reminder on %s', async (operation, input) => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  ctx.hold('reminders.cancel');

  await ctx.helper.act('reminders.cancel', { reminderID });

  const before = await ctx.readOpenCards();

  await ctx.owner.actByName(operation, { reminderID, ...input });

  const after = await ctx.readOpenCards();

  expect({ before: before.length, after: after.length }).toStrictEqual({ before: 1, after: 0 });
});

test('it closes the cards about a one-time reminder when it comes', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Vet',
    note: 'Call the vet',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  ctx.hold('reminders.cancel');

  await ctx.helper.act('reminders.cancel', { reminderID });
  await ctx.runTimersAt('2026-12-16T10:00:00Z');

  const cards = await ctx.readOpenCards();

  expect(cards).toStrictEqual([]);
});

test('it describes a reminder it cannot find as gone', async () => {
  const ctx = await setupTest();

  const unknown = reminderIDInput.parse({ reminderID: 'a-reminder-nobody-set' });

  const description = await ctx.describeCancel(unknown.reminderID);

  expect(description).toStrictEqual({
    sentence: 'Cancel a reminder',
    fields: [{ label: 'Reminder', value: 'gone' }],
  });
});

test('it describes a reminder whose words cannot be read by its next time', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Vet',
    note: 'Call the vet',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.damageWords(reminderID);

  const description = await ctx.describeCancel(reminderID);

  expect(description).toStrictEqual({
    sentence: 'Cancel a reminder',
    fields: [
      { label: 'Reminder', value: "its words can't be read" },
      { label: 'Next time', value: 'Wed 16 Dec, 21:00, Sydney' },
    ],
  });
});

test('it erases a reminder and its timer when the user forgets it, and keeps the others', async () => {
  const ctx = await setupTest();

  const kept = await ctx.setReminder({
    name: 'Hall',
    note: 'Book the village hall',
    when: { at: Date.parse('2026-12-16T11:00:00Z') },
  });

  const forgotten = await ctx.setReminder({
    name: 'Ladder',
    note: 'Return the borrowed ladder',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const result = await ctx.forget(forgotten);
  const timers = await ctx.readTimers();
  const listed = await ctx.list();

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'forgotten' },
    sources: [],
    changed: expect.any(String),
  });

  expect(timers.map((timer) => timer.key)).toStrictEqual([`reminders/${kept}`]);
  expect(listed.reminders.map((reminder) => reminder.reminderID)).toStrictEqual([kept]);
});

test('it says something that quotes a forgotten reminder may stay when its record is damaged', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.damageClear(reminderID);

  const forgotten = await ctx.forget(reminderID);

  expect(forgotten).toMatchObject({
    kind: 'done',
    value: { kind: 'forgotten', mayLeaveQuotes: true },
  });
});

test('it answers a second forget with not-found', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.forget(reminderID);

  const again = await ctx.forget(reminderID);

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it keeps the words and the time of a reminder out of the store bytes', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Lemon tree',
    note: 'Repot the lemon tree',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:17'] } } },
  });

  await ctx.runTimersAt('2026-12-16T22:17:00Z');

  const storeText = ctx.readStoreText();

  expect({
    words: storeText.includes('emon tree'),
    schedule: storeText.includes('"at":["09:17"]'),
  }).toStrictEqual({ words: false, schedule: false });
});

test('it names each listed reminder as a source of the list result', async () => {
  const ctx = await setupTest();

  const first = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const second = await ctx.setReminder({
    name: 'Cat',
    note: 'Feed the cat',
    when: { at: Date.parse('2026-12-16T11:00:00Z') },
  });

  const result = await ctx.owner.act('reminders.list', {});

  invariant(result.kind === 'done', 'the user can list reminders');

  expect(result.sources).toIncludeSameMembers([
    { type: 'reminders.reminder', id: first },
    { type: 'reminders.reminder', id: second },
  ]);
});
