import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedClear, seedDamagedPayload } from '@heynixie/events/test-utils';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import { startTestDistribution } from '@heynixie/test-distribution';
import { buildBench } from '@heynixie/threads/test-utils';
import { readTimers } from '@heynixie/timers/test-utils';
import invariant from 'tiny-invariant';
import { createReminders } from './create-reminders.ts';
import { reminderDue } from './delivery/reminder-due.ts';
import { buildSetReminderInput } from './inputs/build-set-reminder-input.ts';
import { reminderIDInput } from './inputs/reminder-id-input.ts';

async function setupTest() {
  // Runs as a reminder comes due, before anything of it commits.
  const ringing: { onRing: () => void } = { onRing: () => {} };

  // The reminders of the host that runs now, which each restart and crash builds again.
  const current: { remind: ReturnType<typeof createReminders> | null } = { remind: null };

  // What each due reminder sent to the phone.
  const notified: string[] = [];

  const distribution = await startTestDistribution(
    (given) => {
      const remind = createReminders({
        threadID: given.threadID,
        notify: (_wired, text) => {
          notified.push(text);

          return Promise.resolve();
        },
        readZone: () => {
          ringing.onRing();

          return Promise.resolve('Australia/Sydney');
        },
      });

      current.remind = remind;

      return { features: [remind.feature] as const };
    },

    // 20:00 on Wednesday in Sydney.
    { startsAt: '2026-12-16T09:00:00.000Z', zone: 'Australia/Sydney' },
  );

  const readFeature = () => {
    invariant(current.remind, 'the distribution built its reminders');

    return current.remind.feature;
  };

  return Object.assign(distribution, {
    ringing,
    notified,
    readFeature,
    setReminder: async (input: Parameters<typeof distribution.owner.act<'reminders.set'>>[1]) => {
      const set = await distribution.owner.act('reminders.set', input);

      return set.reminderID;
    },
    readPendingTimers: async () => {
      const timers = await readTimers(distribution.kernel);

      return timers.filter((timer) => timer.state === 'pending');
    },

    // Each message of a reminder on the thread.
    readDueMessages: async () => {
      const messages = await distribution.readMessages();

      return messages
        .filter((message) => message.state === 'present')
        .map((message) => ({
          value: reminderDue.value.parse(message.value),
          dueAtMs: message.dueAtMs,
          wakes: message.wakesAtMs !== null,
        }));
    },

    // The event that set a reminder, whose sealed words and clear record a test damages.
    readSetEventID: async (reminderID: string) => {
      const event = await distribution.kernel.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', 'reminders.set')
          .where('subject_id', '=', reminderID)
          .executeTakeFirstOrThrow(),
      );

      return event.event_id;
    },
    describeCancel: (reminderID: ReturnType<typeof reminderIDInput.parse>['reminderID']) =>
      distribution.kernel.read(readFeature(), (tx) =>
        Promise.resolve(readFeature().operations['reminders.cancel'].describe({ reminderID }, tx)),
      ),
  });
}

test('it brings a daily reminder on two days, as two messages', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('reminders.set', {
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.advanceTo('2026-12-16T22:00:00Z');
  await ctx.advanceTo('2026-12-17T22:00:00Z');

  const messages = await ctx.readDueMessages();
  const listed = await ctx.owner.act('reminders.list', {});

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
] as const)('it keeps a skipped time skipped through an edit with %s', async (_name, change) => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.owner.act('reminders.skip', { reminderID });

  const edited = await ctx.owner.attempt('reminders.edit', { reminderID, ...change });

  expect(edited).toMatchObject({
    kind: 'done',
    value: {
      reminderID,
      timing: 'every day at 09:00 (Australia/Sydney)',
      next: ['2026-12-18T09:00+11:00', '2026-12-19T09:00+11:00', '2026-12-20T09:00+11:00'],
    },
  });
});

test('it stops the repeat and keeps the message that already arrived', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ladder',
    note: 'Return the borrowed ladder',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.advanceTo('2026-12-16T22:00:00Z');

  const traces = await forgetAndReadTraces(ctx.kernel, {
    words: 'Return the borrowed ladder',
    forget: () => ctx.owner.attempt('reminders.forget', { reminderID }),
  });

  await ctx.advanceTo('2026-12-17T22:00:00Z');

  const timers = await ctx.readPendingTimers();
  const messages = await ctx.readDueMessages();
  const listed = await ctx.owner.act('reminders.list', {});

  const versions = traces.after.filter((trace) => trace.startsWith('log: reminders.'));

  expect({
    before: traces.before,
    after: traces.after,
    versions,
    timers,
    messages,
    listed,
  }).toStrictEqual({
    before: expect.arrayContaining(['log: reminders.set']),
    after: expect.arrayContaining(['log: kernel.action-started']),
    versions: [],
    timers: [],
    messages: [expect.objectContaining({ value: expect.objectContaining({ name: 'Ladder' }) })],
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

  const setEventID = await ctx.readSetEventID(damaged);

  await seedDamagedPayload(ctx.kernel.store, setEventID);

  const listed = await ctx.owner.act('reminders.list', {});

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

test('it leaves distant reminder payloads unopened on the first page', async () => {
  const ctx = await setupTest();

  const ids: string[] = [];

  for (let day = 1; day <= 12; day += 1) {
    const id = await ctx.setReminder({
      name: `Tray ${String(day)}`,
      note: 'x'.repeat(9000),
      when: { at: ctx.kernel.clock.now() + day * 86_400_000 },
    });

    ids.push(id);
  }

  const result = await ctx.owner.attempt('reminders.list', {});

  invariant(result.kind === 'done');

  const opened = result.sources?.map((source) => source.id) ?? [];

  expect(opened).toContain(ids.at(-1) ?? '');
  expect(opened.filter((id) => ids.includes(id))).toHaveLength(3);
});

test('it gives every reminder once over the pages of a long list, the one set last first', async () => {
  const ctx = await setupTest();

  const set: string[] = [];

  for (const day of [1, 2, 3]) {
    const reminderID = await ctx.setReminder({
      name: `Bed ${String(day)}`,
      note: 'x'.repeat(9000),
      when: { at: ctx.kernel.clock.now() + day * 86_400_000 },
    });

    set.push(reminderID);
  }

  const read = [await ctx.owner.act('reminders.list', {})];

  while (read.at(-1)?.next !== null) {
    const page = await ctx.owner.act('reminders.list', { after: read.at(-1)?.next ?? 0 });

    read.push(page);
  }

  const pages = read.map((page) => page.reminders);

  expect(
    pages.map((page) => page.map((reminder) => String(reminder.reminderID))),
  ).toStrictEqual<unknown>([[set[2], set[1]], [set[0]]]);
});

test('it says that a one-time reminder is an hour late when nixie was off as it came due', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('reminders.set', {
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  ctx.kernel.clock.advance(2 * 3_600_000);

  await ctx.crash();
  await ctx.advanceTo(ctx.kernel.clock.now());

  // A second round finds nothing more.
  await ctx.advanceTo(ctx.kernel.clock.now());

  const messages = await ctx.readDueMessages();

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

  await ctx.owner.act('reminders.set', {
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.advanceTo('2026-12-16T10:00:00Z');

  const listed = await ctx.owner.act('reminders.list', {});

  await ctx.advanceTo('2026-12-17T10:00:00Z');

  const dayLater = await ctx.owner.act('reminders.list', {});

  await ctx.advanceTo('2026-12-17T10:00:01Z');

  const afterThat = await ctx.owner.act('reminders.list', {});
  const messages = await ctx.readDueMessages();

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

  await ctx.owner.act('reminders.set', {
    name: 'Porch',
    note: 'Sweep the porch',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.owner.act('reminders.set', {
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:30:00Z') },
  });

  await ctx.advanceTo('2026-12-16T10:00:00Z');

  const crashed = Promise.withResolvers<void>();

  ctx.ringing.onRing = () => {
    ctx.ringing.onRing = () => {};

    // nixie is down until 12:30, so the next host is the one to deliver.
    ctx.kernel.clock.advance(Date.parse('2026-12-16T12:30:00Z') - ctx.kernel.clock.now());
    crashed.resolve(ctx.crash());
  };

  void ctx.advanceTo('2026-12-16T10:30:00Z');

  await crashed.promise;

  await ctx.advanceTo('2026-12-16T12:30:00Z');
  await ctx.advanceTo('2026-12-17T12:30:00Z');

  const messages = await ctx.readDueMessages();

  expect(messages.map((message) => [message.value.note, message.value.late])).toStrictEqual([
    ['Sweep the porch', null],
    ['Water the ferns', '2 h'],
  ]);
});

test('it never delivers a reminder again after a crash right after its delivery committed', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('reminders.set', {
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.advanceTo('2026-12-16T10:00:00Z');
  await ctx.crash();
  await ctx.advanceTo('2026-12-16T12:00:00Z');

  const messages = await ctx.readDueMessages();

  expect(messages.map((message) => message.value.late)).toStrictEqual([null]);
});

test('it keeps only the last 3 times that a repeat came', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('reminders.set', {
    name: 'Stretch',
    note: 'Stand up and stretch',
    when: { schedule: { repeat: { frequency: 'hourly' } } },
  });

  await ctx.advanceTo('2026-12-16T10:00:00Z');
  await ctx.advanceTo('2026-12-16T11:00:00Z');
  await ctx.advanceTo('2026-12-16T12:00:00Z');
  await ctx.advanceTo('2026-12-16T13:00:00Z');

  const listed = await ctx.owner.act('reminders.list', {});

  expect(listed.reminders[0]?.cameAtMs).toStrictEqual([
    Date.parse('2026-12-16T11:00:00Z'),
    Date.parse('2026-12-16T12:00:00Z'),
    Date.parse('2026-12-16T13:00:00Z'),
  ]);
});

test('it gives the time it was set for in the zone that its schedule names', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('reminders.set', {
    name: 'Call',
    note: 'Call the office',
    when: {
      schedule: { repeat: { frequency: 'daily', at: ['10:00'] }, zone: 'Europe/London' },
    },
  });

  await ctx.advanceTo('2026-12-16T10:00:00Z');

  const messages = await ctx.readDueMessages();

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

  const setEventID = await ctx.readSetEventID(reminderID);

  await seedDamagedPayload(ctx.kernel.store, setEventID);

  await ctx.advanceTo('2026-12-16T10:00:00Z');

  const messages = await ctx.readDueMessages();

  expect(messages.map((message) => message.value)).toStrictEqual([
    { name: null, note: null, setFor: 'Wed 16 Dec, 21:00, Sydney', late: null },
  ]);
});

test('it sends the name of a reminder to the phone as it comes due, and not before', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('reminders.set', {
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.advanceTo('2026-12-16T09:59:00Z');

  const before = [...ctx.notified];

  await ctx.advanceTo('2026-12-16T10:00:00Z');

  expect([before, ctx.notified]).toStrictEqual([[], ['Ferns']]);
});

test('it sends a plain line for a due reminder whose words cannot be read', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const setEventID = await ctx.readSetEventID(reminderID);

  await seedDamagedPayload(ctx.kernel.store, setEventID);

  await ctx.advanceTo('2026-12-16T10:00:00Z');

  expect(ctx.notified).toStrictEqual(['A reminder is due.']);
});

test('it keeps a reminder to come, and tries again, when its thread has ended', async () => {
  const built: Pick<ReturnType<typeof buildBench>, 'work'>[] = [];

  // A thread of its own, which the test can end: the distribution's own stays open.
  const ctx = await startTestDistribution(
    (given) => {
      const bench = buildBench({});

      const remind = createReminders({
        threadID: 'home',
        readZone: given.readZone,
      });

      built.push(bench);

      return { features: [remind.feature, bench.feature] as const };
    },
    { startsAt: '2026-12-16T09:00:00.000Z', zone: 'Australia/Sydney' },
  );

  const [bench] = built;

  invariant(bench, 'the distribution built its bench');

  await ctx.kernel.host.writePorts((wired) => bench.work.open(wired, { id: 'home', cause: [] }));

  await ctx.owner.act('reminders.set', {
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.kernel.host.writePorts((wired) => bench.work.finish(wired, 'home', { leave: 'ended' }));
  await ctx.advanceTo('2026-12-16T10:00:00Z');

  const listed = await ctx.owner.act('reminders.list', {});
  const timers = await readTimers(ctx.kernel);
  const failed = await ctx.kernel.readKindPayloads('timers.failed');

  expect({
    states: listed.reminders.map((reminder) => reminder.state),
    timers: timers.filter((timer) => timer.state === 'pending').length,
    failure: failed.at(-1),
  }).toStrictEqual({
    states: ['scheduled'],
    timers: 1,
    failure: {
      kind: 'present',
      payload: expect.objectContaining({
        error: expect.stringContaining('the thread home took no reminder: ended'),
      }),
    },
  });
});

test('it returns the start date of a daily reminder', async () => {
  const ctx = await setupTest();

  const result = await ctx.owner.act('reminders.set', {
    name: 'Sketch',
    note: 'Draw a tree',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'], starts: '2027-01-04' } } },
  });

  expect(result.timing).toBe('every day at 09:00 from Mon 4 Jan 2027 (Australia/Sydney)');
});

test('it returns the time in words and the next 3 times of an hourly repeat within its hours', async () => {
  const ctx = await setupTest();

  const result = await ctx.owner.attempt('reminders.set', {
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

test('it sets a reminder that repeats every minute', async () => {
  const ctx = await setupTest();

  const result = await ctx.owner.act('reminders.set', {
    name: 'Kiln',
    note: 'Look at the kiln',
    when: {
      schedule: { repeat: { frequency: 'minutely', starts: '2026-12-17' } },
    },
  });

  expect(result).toStrictEqual({
    reminderID: expect.any(String),
    timing: 'every minute from Thu 17 Dec 2026 (Australia/Sydney)',
    next: ['2026-12-17T00:00+11:00', '2026-12-17T00:01+11:00', '2026-12-17T00:02+11:00'],
  });
});

test('it moves a one-time reminder to a repeat every minute', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Bread',
    note: 'Check the crust',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const result = await ctx.owner.act('reminders.edit', {
    reminderID,
    when: { schedule: { repeat: { frequency: 'minutely', starts: '2026-12-17' } } },
  });

  expect(result).toStrictEqual({
    reminderID,
    timing: 'every minute from Thu 17 Dec 2026 (Australia/Sydney)',
    next: ['2026-12-17T00:00+11:00', '2026-12-17T00:01+11:00', '2026-12-17T00:02+11:00'],
  });
});

test('it delivers a reminder at successive minutes', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Seedlings',
    note: 'Check the cover',
    when: {
      schedule: {
        repeat: { frequency: 'minutely' },
        hours: { from: '20:01', until: '20:02' },
      },
    },
  });

  await ctx.advanceTo('2026-12-16T09:01:00Z');
  await ctx.advanceTo('2026-12-16T09:02:00Z');

  expect(ctx.notified).toStrictEqual(['Seedlings', 'Seedlings']);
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

  const skipped = await ctx.owner.attempt('reminders.skip', { reminderID });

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
] as const)(
  'it refuses %s at its field, asks nobody and sets nothing',
  async (_name, when, path, message) => {
    const ctx = await setupTest();

    ctx.hold('reminders.set');

    const result = await ctx.owner.attempt('reminders.set', {
      name: 'Ferns',
      note: 'Water the ferns',
      when,
    });

    const timers = await ctx.readPendingTimers();
    const cards = await ctx.readOpenCards();

    expect({ result, cards, timers }).toStrictEqual({
      result: { kind: 'invalid', issues: [{ path, message }] },
      cards: [],
      timers: [],
    });
  },
);

test.each([
  ['name', 'set name to a short name for the reminder'],
  ['note', 'set note to the words the reminder should say'],
])('it refuses a reminder with a blank %s', async (field, message) => {
  const ctx = await setupTest();

  const result = await ctx.owner.attempt('reminders.set', {
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: ctx.kernel.clock.now() + 60_000 },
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

  await ctx.owner.act('reminders.edit', {
    reminderID,
    when: { at: Date.parse('2026-12-16T11:00:00Z') },
  });

  await ctx.advanceTo('2026-12-16T10:00:00Z');

  const tooEarly = await ctx.readDueMessages();

  await ctx.advanceTo('2026-12-16T11:00:00Z');

  const messages = await ctx.readDueMessages();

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

  await ctx.owner.act('reminders.set', {
    name: 'Cello',
    note: 'Tune the cello',
    when: { at: Date.parse('2026-12-16T12:00:00Z') },
  });

  await ctx.owner.act('reminders.edit', { reminderID, name: 'Animals' });
  await ctx.owner.act('reminders.edit', { reminderID, note: 'Call the vet about the cat' });

  const listed = await ctx.owner.act('reminders.list', {});

  await ctx.advanceTo('2026-12-16T10:00:00Z');

  const messages = await ctx.readDueMessages();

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

  await ctx.owner.act('reminders.edit', {
    reminderID,
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  const repeating = await ctx.readPendingTimers();

  await ctx.advanceTo('2026-12-16T22:00:00Z');

  await ctx.owner.act('reminders.edit', {
    reminderID,
    when: { at: Date.parse('2026-12-17T10:00:00Z') },
  });

  const once = await ctx.readPendingTimers();

  await ctx.advanceTo('2026-12-17T10:00:00Z');
  await ctx.advanceTo('2026-12-17T22:00:00Z');

  const messages = await ctx.readDueMessages();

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

  const result = await ctx.owner.attempt('reminders.edit', { reminderID });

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

  const result = await ctx.owner.attempt('reminders.edit', {
    reminderID,
    when: { at: Date.parse('2026-12-16T08:00:00Z') },
  });

  const timers = await ctx.readPendingTimers();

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

  const skipped = await ctx.owner.attempt('reminders.skip', { reminderID });

  await ctx.advanceTo('2026-12-16T22:00:00Z');

  const dropped = await ctx.readDueMessages();

  await ctx.advanceTo('2026-12-17T22:00:00Z');

  const messages = await ctx.readDueMessages();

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

  const edited = await ctx.owner.attempt('reminders.edit', {
    reminderID,
    note: 'Water the ferns and the moss',
  });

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

  const snoozed = await ctx.owner.attempt('reminders.snooze', {
    reminderID,
    untilMs: Date.parse('2026-12-17T04:00:00Z'),
  });

  await ctx.advanceTo('2026-12-16T22:00:00Z');

  const early = await ctx.readDueMessages();

  await ctx.advanceTo('2026-12-17T04:00:00Z');

  const messages = await ctx.readDueMessages();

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

  const result = await ctx.owner.attempt('reminders.snooze', {
    reminderID,
    untilMs: Date.parse(until),
  });

  const listed = await ctx.owner.act('reminders.list', {});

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
] as const)(
  'it refuses %s of a one-time reminder and says what to use',
  async (operation, input) => {
    const ctx = await setupTest();

    const reminderID = await ctx.setReminder({
      name: 'Vet',
      note: 'Call the vet',
      when: { at: Date.parse('2026-12-16T10:00:00Z') },
    });

    const result = await ctx.owner.attempt(operation, { reminderID, ...input });

    expect(result).toMatchObject({
      kind: 'refused',
      refusal: {
        kind: 'comes-once',
        sentence: 'That is a one-time reminder. Edit it to move it, or cancel it.',
      },
    });
  },
);

test.each([
  ['reminders.edit', { note: 'Water them well' }],
  ['reminders.skip', {}],
  ['reminders.snooze', { untilMs: Date.parse('2026-12-17T04:00:00Z') }],
  ['reminders.cancel', {}],
] as const)(
  'it finds no reminder for %s of one whose words cannot be read',
  async (operation, input) => {
    const ctx = await setupTest();

    const reminderID = await ctx.setReminder({
      name: 'Ferns',
      note: 'Water the ferns',
      when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
    });

    const setEventID = await ctx.readSetEventID(reminderID);

    await seedDamagedPayload(ctx.kernel.store, setEventID);

    const result = await ctx.owner.attempt(operation, { reminderID, ...input });

    expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
  },
);

test.each([
  ['reminders.edit', { note: 'Call the vet twice' }],
  ['reminders.skip', {}],
  ['reminders.snooze', { untilMs: Date.parse('2026-12-17T04:00:00Z') }],
  ['reminders.cancel', {}],
] as const)(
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
    await ctx.advanceTo('2026-12-16T10:00:00Z');

    ctx.hold(operation);

    const ofCame = await ctx.owner.attempt(operation, { reminderID: came, ...input });
    const ofCancelled = await ctx.owner.attempt(operation, { reminderID: cancelled, ...input });
    const ofNone = await ctx.owner.attempt(operation, { reminderID: 'nobody-set-it', ...input });
    const cards = await ctx.readOpenCards();

    expect({ ofCame, ofCancelled, ofNone, cards }).toMatchObject({
      ofCame: { kind: 'refused', refusal: { kind: 'delivered' } },
      ofCancelled: { kind: 'refused', refusal: { kind: 'cancelled' } },
      ofNone: { kind: 'refused', refusal: { kind: 'not-found' } },
      cards: [],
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

  const result = await ctx.owner.attempt('reminders.cancel', { reminderID });

  await ctx.advanceTo('2026-12-16T22:00:00Z');

  const messages = await ctx.readDueMessages();
  const timers = await ctx.readPendingTimers();
  const listed = await ctx.owner.act('reminders.list', {});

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

  const operations = ctx.readFeature().operations;
  const untilMs = Date.parse('2026-12-17T04:00:00Z');

  const impacts = await ctx.kernel.read(ctx.readFeature(), async (read) => {
    const tx = {
      ...read,
      action: {
        actor: { id: 'owner', label: 'Owner' },
        cause: [],
        onlyUses: [],
        mayUse: () => false,
      },
    };

    return {
      set: await operations['reminders.set'].impact(
        buildSetReminderInput(undefined).parse({
          name: 'Ferns',
          note: 'Water the ferns',
          when: { at: untilMs },
        }),
        tx,
      ),
      edit: await operations['reminders.edit'].impact({ reminderID, name: 'Plants' }, tx),
      snooze: await operations['reminders.snooze'].impact({ reminderID, untilMs }, tx),
      skip: await operations['reminders.skip'].impact({ reminderID }, tx),
      cancel: await operations['reminders.cancel'].impact({ reminderID }, tx),
    };
  });

  expect({
    set: impacts.set.undoable,
    edit: impacts.edit.undoable,
    snooze: impacts.snooze.undoable,
    skip: impacts.skip.undoable,
    cancel: impacts.cancel.undoable,
  }).toStrictEqual({ set: true, edit: true, snooze: false, skip: false, cancel: false });
});

test('it shows every caller every reminder, whoever set it', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const listed = await ctx.assistant.attempt('reminders.list', {});
  const cancelled = await ctx.assistant.attempt('reminders.cancel', { reminderID });

  expect({ listed, cancelled }).toMatchObject({
    listed: { kind: 'done', value: { reminders: [{ reminderID }] } },
    cancelled: { kind: 'done' },
  });
});

test('it shows both day constraints on the approval card', async () => {
  const ctx = await setupTest();

  ctx.hold('reminders.set');

  await ctx.assistant.attempt('reminders.set', {
    name: 'Sketch',
    note: 'Draw a tree',
    when: {
      schedule: {
        repeat: { frequency: 'monthly', byDay: ['mon'], byMonthDay: [1], at: ['09:00'] },
      },
    },
  });

  const cards = await ctx.readOpenCards();

  expect(
    cards.map((card) => card.description?.fields.find((field) => field.label === 'When')),
  ).toStrictEqual([
    {
      label: 'When',
      value: 'every month, on day 1 but only on Monday at 09:00 (Australia/Sydney)',
    },
  ]);
});

test('it lists the full timing of a reminder that skips missed times', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    name: 'Sketch',
    note: 'Draw a tree',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, catchUp: 'skip' } },
  });

  const listed = await ctx.owner.act('reminders.list', {});

  expect(listed.reminders.map((reminder) => reminder.timing)).toStrictEqual([
    'every day at 09:00 (Australia/Sydney), skipping missed times',
  ]);
});

test('it shows the time in words and the next time on the card of a set, and lets the words change', async () => {
  const ctx = await setupTest();

  ctx.hold('reminders.set');

  await ctx.assistant.attempt('reminders.set', {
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

  await ctx.assistant.attempt('reminders.set', {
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

  await ctx.assistant.attempt('reminders.edit', { reminderID, note: 'Water them well' });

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

test('it previews the time after a skip when an edit reorders weekdays', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Seeds',
    note: 'Check the trays',
    when: { schedule: { repeat: { frequency: 'weekly', byDay: ['fri', 'thu'], at: ['09:00'] } } },
  });

  await ctx.owner.act('reminders.skip', { reminderID });

  ctx.hold('reminders.edit');

  await ctx.assistant.attempt('reminders.edit', {
    reminderID,
    when: { schedule: { repeat: { frequency: 'weekly', byDay: ['thu', 'fri'], at: ['09:00'] } } },
  });

  const cards = await ctx.readOpenCards();

  expect(cards.map((card) => card.description?.fields.at(-1))).toStrictEqual([
    { label: 'Next time', value: 'Fri 18 Dec, 09:00, Sydney' },
  ]);
});

test.each([
  ['spells out the interval', {}, {}, 'Fri 18 Dec, 09:00, Sydney'],
  ['drops a past start', { starts: '2026-12-10' }, {}, 'Fri 18 Dec, 09:00, Sydney'],
  ['drops a future start', { starts: '2026-12-21' }, {}, 'Thu 17 Dec, 09:00, Sydney'],
  ['adds the original start', {}, { starts: '2026-12-16' }, 'Fri 18 Dec, 09:00, Sydney'],
] as const)(
  'it previews the next time after a skip when an edit %s',
  async (_, before, after, next) => {
    const ctx = await setupTest();

    const reminderID = await ctx.setReminder({
      name: 'Ferns',
      note: 'Water the ferns',
      when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'], ...before } } },
    });

    await ctx.owner.act('reminders.skip', { reminderID });

    ctx.hold('reminders.edit');

    await ctx.assistant.attempt('reminders.edit', {
      reminderID,
      when: { schedule: { repeat: { frequency: 'daily', interval: 1, at: ['09:00'], ...after } } },
    });

    const cards = await ctx.readOpenCards();

    expect(cards.map((card) => card.description?.fields.at(-1))).toStrictEqual([
      { label: 'Next time', value: next },
    ]);
  },
);

test.each([
  ['reminders.skip', {}, '2026-12-16T22:00:00Z'],
  ['reminders.snooze', { untilMs: Date.parse('2026-12-17T04:00:00Z') }, '2026-12-16T22:00:00Z'],
] as const)(
  'it closes the card of %s at the time it is about',
  async (operation, input, expiresAt) => {
    const ctx = await setupTest();

    const reminderID = await ctx.setReminder({
      name: 'Ferns',
      note: 'Water the ferns',
      when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
    });

    ctx.hold(operation);

    await ctx.assistant.attempt(operation, { reminderID, ...input });

    const cards = await ctx.readOpenCards();

    expect(cards.map((card) => [card.operation, card.expiresAtMs])).toStrictEqual([
      [operation, Date.parse(expiresAt)],
    ]);
  },
);

test.each([
  ['reminders.edit', { name: 'Plants' }],
  ['reminders.skip', {}],
  ['reminders.snooze', { untilMs: Date.parse('2026-12-17T04:00:00Z') }],
] as const)('it closes the other cards about a reminder on %s', async (operation, input) => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  ctx.hold('reminders.cancel');

  await ctx.assistant.attempt('reminders.cancel', { reminderID });

  const before = await ctx.readOpenCards();

  await ctx.owner.attempt(operation, { reminderID, ...input });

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

  await ctx.assistant.attempt('reminders.cancel', { reminderID });
  await ctx.advanceTo('2026-12-16T10:00:00Z');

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

  const setEventID = await ctx.readSetEventID(reminderID);

  await seedDamagedPayload(ctx.kernel.store, setEventID);

  const description = await ctx.describeCancel(reminderID);

  expect(description).toStrictEqual({
    sentence: 'Cancel a reminder',
    fields: [
      { label: 'Reminder', value: "its words can't be read" },
      { label: 'Next time', value: 'Wed 16 Dec, 21:00, Sydney' },
    ],
  });
});

test('it erases a forgotten reminder, cancels its timer and keeps the others', async () => {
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

  const result = await ctx.owner.attempt('reminders.forget', { reminderID: forgotten });
  const timers = await ctx.readPendingTimers();
  const listed = await ctx.owner.act('reminders.list', {});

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

test('it stops a restored repeat when its erased reminder would next come due', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.advanceTo('2026-12-16T22:00:00Z');

  const kept = await ctx.setReminder({
    name: 'Hall',
    note: 'Book the village hall',
    when: { at: Date.parse('2026-12-17T23:00:00Z') },
  });

  // A legacy copy joined with later keys can lack the reminder's keys while it still has the
  // uncancelled timer.
  await ctx.kernel.write(ctx.readFeature(), (tx) =>
    tx.forget({ type: 'reminders.reminder', id: reminderID }),
  );

  await ctx.kernel.writeRestored({ copyID: 'older-copy', takenAtMs: ctx.kernel.clock.now() });
  await ctx.kernel.capability().actByName('kernel.resume', {});
  await ctx.advanceTo('2026-12-17T22:00:00Z');

  const pending = await ctx.readPendingTimers();
  const messages = await ctx.readDueMessages();

  expect({
    pending: pending.map((timer) => timer.key),
    delivered: messages.map((message) => message.value.name),
  }).toStrictEqual({ pending: [`reminders/${kept}`], delivered: ['Ferns'] });
});

test('it forgets a damaged reminder', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  const setEventID = await ctx.readSetEventID(reminderID);

  await seedDamagedClear(ctx.kernel.store, setEventID);

  const forgotten = await ctx.owner.attempt('reminders.forget', { reminderID });

  expect(forgotten).toMatchObject({
    kind: 'done',
    value: { kind: 'forgotten' },
  });
});

test('it answers a second forget with not-found', async () => {
  const ctx = await setupTest();

  const reminderID = await ctx.setReminder({
    name: 'Ferns',
    note: 'Water the ferns',
    when: { at: Date.parse('2026-12-16T10:00:00Z') },
  });

  await ctx.owner.attempt('reminders.forget', { reminderID });

  const again = await ctx.owner.attempt('reminders.forget', { reminderID });

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it keeps the words and the time of a reminder out of the store bytes', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('reminders.set', {
    name: 'Lemon tree',
    note: 'Repot the lemon tree',
    when: { schedule: { repeat: { frequency: 'daily', at: ['09:17'] } } },
  });

  await ctx.advanceTo('2026-12-16T22:17:00Z');

  const storeText = Buffer.from(ctx.kernel.store.readBytes()).toString('latin1');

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

  const result = await ctx.owner.attempt('reminders.list', {});

  invariant(result.kind === 'done', 'the user can list reminders');

  expect(result.sources).toIncludeSameMembers([
    { type: 'reminders.reminder', id: first },
    { type: 'reminders.reminder', id: second },
  ]);
});
