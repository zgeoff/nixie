import { expect, onTestFinished, test } from 'bun:test';
import { manualClock } from '@heynixie/core/test-utils';
import { startReminders } from './start-reminders.ts';

async function setupTest() {
  const clock = manualClock(Date.parse('2026-12-16T09:00:00.000Z'));

  const testbed = await startReminders(clock);

  onTestFinished(() => testbed.stop());

  return { clock, ...testbed };
}

test('it delivers a due reminder once into conversation, with a copies reference to the reminder', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: t0 + 60_000 });

  ctx.clock.advance(60_000);

  await ctx.runWorkers();

  const reminders = await ctx.readReminders('all');
  const messages = await ctx.readMessages();

  const received = ctx.readHistory().find((event) => event.kind === 'conversation.received');

  expect(ctx.receiver.offered).toStrictEqual([`reminders/${set.occurrenceID}`]);

  expect(reminders).toStrictEqual([
    {
      reminderID: set.reminderID,
      occurrenceID: set.occurrenceID,
      ownerID: ctx.ownerID,
      text: 'Water the ferns',
      dueAtMs: t0 + 60_000,
      state: 'delivered',
      attempts: 1,
      lastReason: null,
      receipt: expect.any(String),
      createdAtMs: t0,
      settledAtMs: t0 + 60_000,
    },
  ]);

  expect(messages).toStrictEqual([
    expect.objectContaining({ state: 'present', text: 'Water the ferns' }),
  ]);

  expect(received?.references).toStrictEqual([
    { role: 'copies', target: { type: 'reminder', id: set.reminderID } },
  ]);
});

test('it does not offer a reminder before its due time', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({ text: 'Call the vet', dueAtMs: ctx.clock.now() + 60_000 });

  ctx.clock.advance(59_998);

  await ctx.runWorkers();

  expect(ctx.receiver.offered).toStrictEqual([]);
});

test('it refuses a repeating reminder and appends nothing', async () => {
  const ctx = await setupTest();

  const before = ctx.readHistory().length;
  const input = { text: 'Stretch', dueAtMs: ctx.clock.now() + 60_000, repeat: 'daily' };

  const result = await ctx.owner().call('reminders.set', input);

  expect(result).toStrictEqual({
    kind: 'invalid',
    issue: 'repeating reminders are not supported yet; drop repeat and set a one-time reminder',
  });

  expect(ctx.readHistory()).toHaveLength(before);
});

test('it refuses a reminder with blank text, so conversation never receives one', async () => {
  const ctx = await setupTest();

  const before = ctx.readHistory().length;

  const result = await ctx
    .owner()
    .call('reminders.set', { text: '  ', dueAtMs: ctx.clock.now() + 60_000 });

  expect(result).toStrictEqual({ kind: 'invalid', issue: expect.any(String) });
  expect(ctx.readHistory()).toHaveLength(before);
});

test.each([
  ['now', 0],
  ['a second ago', -1000],
])('it refuses a reminder due %s and appends nothing', async (_name, offsetMs) => {
  const ctx = await setupTest();

  const before = ctx.readHistory().length;
  const t0 = ctx.clock.now();

  const result = await ctx
    .owner()
    .call('reminders.set', { text: 'Stretch', dueAtMs: t0 + offsetMs });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'in-the-past', nowMs: t0 } });
  expect(ctx.readHistory()).toHaveLength(before);
});

test('it stops delivery on cancel and keeps the text and history', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Book the dentist', dueAtMs: t0 + 60_000 });
  const result = await ctx.owner().call('reminders.cancel', { reminderID: set.reminderID });

  ctx.clock.advance(120_000);

  await ctx.runWorkers();

  const reminders = await ctx.readReminders('all');

  const events = ctx
    .readHistory()
    .filter((event) => event.subject.type === 'reminder')
    .map((event) => [event.kind, event.payload.kind]);

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'cancelled' } });
  expect(ctx.receiver.offered).toStrictEqual([]);

  expect(reminders).toStrictEqual([
    expect.objectContaining({ text: 'Book the dentist', state: 'cancelled', settledAtMs: t0 }),
  ]);

  expect(events).toStrictEqual([
    ['reminders.set', 'present'],
    ['reminders.cancelled', 'present'],
  ]);
});

test('it leaves a cancelled reminder out of the upcoming list', async () => {
  const ctx = await setupTest();

  const set = await ctx.setReminder({
    text: 'Book the dentist',
    dueAtMs: ctx.clock.now() + 60_000,
  });

  await ctx.owner().call('reminders.cancel', { reminderID: set.reminderID });

  const result = await ctx.owner().call('reminders.list', {});

  expect(result).toStrictEqual({ kind: 'done', value: [] });
});

test('it answers cancel with delivered for a reminder already delivered', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Feed the cat', dueAtMs: ctx.clock.now() + 1 });

  await ctx.runWorkers();

  const result = await ctx.owner().call('reminders.cancel', { reminderID: set.reminderID });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'delivered' } });
});

test('it answers a second cancel with already-cancelled', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Feed the cat', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx.owner().call('reminders.cancel', { reminderID: set.reminderID });

  const result = await ctx.owner().call('reminders.cancel', { reminderID: set.reminderID });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'already-cancelled' } });
});

test('it moves the due time on reschedule and keeps the occurrence key', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Pick up the parcel', dueAtMs: t0 + 60_000 });

  const result = await ctx.owner().call('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: t0 + 3_600_000,
  });

  ctx.clock.advance(60_000);

  await ctx.runWorkers();

  const offeredAtOldTime = [...ctx.receiver.offered];

  ctx.clock.advance(3_540_000);

  await ctx.runWorkers();

  expect(result).toStrictEqual({
    kind: 'done',
    value: {
      kind: 'rescheduled',
      reminderID: set.reminderID,
      occurrenceID: set.occurrenceID,
      dueAtMs: t0 + 3_600_000,
    },
  });

  expect({ offeredAtOldTime, offeredAtNewTime: ctx.receiver.offered }).toStrictEqual({
    offeredAtOldTime: [],
    offeredAtNewTime: [`reminders/${set.occurrenceID}`],
  });
});

test('it refuses a reschedule to now and delivers at the old time', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Pick up the parcel', dueAtMs: t0 + 60_000 });

  const result = await ctx
    .owner()
    .call('reminders.reschedule', { reminderID: set.reminderID, dueAtMs: t0 });

  ctx.clock.advance(60_000);

  await ctx.runWorkers();

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'in-the-past', nowMs: t0 } });
  expect(ctx.receiver.offered).toStrictEqual([`reminders/${set.occurrenceID}`]);
});

test('it never brings back a delivered reminder on reschedule', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Feed the cat', dueAtMs: ctx.clock.now() + 1 });

  await ctx.runWorkers();

  const result = await ctx.owner().call('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: ctx.clock.now() + 60_000,
  });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'delivered' } });
});

test('it never brings back a cancelled reminder on reschedule', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Feed the cat', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx.owner().call('reminders.cancel', { reminderID: set.reminderID });

  const result = await ctx.owner().call('reminders.reschedule', {
    reminderID: set.reminderID,
    dueAtMs: ctx.clock.now() + 120_000,
  });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'cancelled' } });
});

test('it shows a waiting reminder, records each try, then delivers when the receiver accepts', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Stretch', dueAtMs: ctx.clock.now() + 1 });

  ctx.receiver.mode = 'wait';

  await ctx.runWorkers();

  ctx.clock.advance(60_000);

  await ctx.runWorkers();

  const waiting = await ctx.readReminders('upcoming');

  ctx.receiver.mode = 'accept';

  ctx.clock.advance(120_000);

  await ctx.runWorkers();

  const reminders = await ctx.readReminders('all');

  const kinds = ctx
    .readHistory()
    .filter((event) => event.subject.type === 'reminder')
    .map((event) => event.kind);

  expect(waiting).toStrictEqual([
    expect.objectContaining({ state: 'waiting', attempts: 2, lastReason: 'do not disturb' }),
  ]);

  expect(reminders).toStrictEqual([
    expect.objectContaining({
      reminderID: set.reminderID,
      state: 'delivered',
      attempts: 3,
      lastReason: null,
    }),
  ]);

  expect(kinds).toStrictEqual([
    'reminders.set',
    'reminders.waiting',
    'reminders.waiting',
    'reminders.delivered',
  ]);
});

test('it rolls back a receiver that throws after writing, shows failing, and delivers once on retry', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({ text: 'Return the ladder', dueAtMs: ctx.clock.now() + 1 });

  ctx.receiver.mode = 'throw-after-write';

  await ctx.runWorkers();

  const failing = await ctx.readReminders('upcoming');
  const messagesAfterFailure = await ctx.readMessages();

  ctx.receiver.mode = 'accept';

  ctx.clock.advance(60_000);

  await ctx.runWorkers();

  const messages = await ctx.readMessages();

  const kinds = ctx
    .readHistory()
    .filter((event) => event.subject.type === 'reminder')
    .map((event) => event.kind);

  expect({ failing, messagesAfterFailure }).toStrictEqual({
    failing: [
      expect.objectContaining({
        state: 'failing',
        attempts: 1,
        lastReason: 'inbox crashed after writing',
      }),
    ],
    messagesAfterFailure: [],
  });

  expect(messages).toStrictEqual([
    expect.objectContaining({ state: 'present', text: 'Return the ladder' }),
  ]);

  expect(kinds).toStrictEqual([
    'reminders.set',
    'reminders.delivery-failed',
    'reminders.delivered',
  ]);
});

test('it rolls back the delivery when the timer handler throws after reminders wrote, and delivers once on retry', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({ text: 'Lock the shed', dueAtMs: ctx.clock.now() + 1 });

  ctx.receiver.mode = 'throw-after-handler';

  await ctx.runWorkers();

  const messagesAfterCrash = await ctx.readMessages();
  const remindersAfterCrash = await ctx.readReminders('upcoming');

  ctx.receiver.mode = 'accept';

  ctx.clock.advance(60_000);

  await ctx.runWorkers();

  const messages = await ctx.readMessages();

  const delivered = ctx.readHistory().filter((event) => event.kind === 'reminders.delivered');

  expect({ messagesAfterCrash, remindersAfterCrash }).toStrictEqual({
    messagesAfterCrash: [],
    remindersAfterCrash: [expect.objectContaining({ state: 'scheduled', attempts: 0 })],
  });

  expect(messages).toHaveLength(1);
  expect(delivered).toHaveLength(1);
});

test('it keeps retrying a failing reminder with no cap', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({ text: 'Return the ladder', dueAtMs: ctx.clock.now() + 1 });

  ctx.receiver.mode = 'throw-after-write';

  await ctx.runWorkers();

  for (const waitMs of [
    60_000, 120_000, 240_000, 480_000, 960_000, 1_920_000, 3_600_000, 3_600_000, 3_600_000,
  ]) {
    ctx.clock.advance(waitMs);

    await ctx.runWorkers();
  }

  const result = await ctx.owner().call('reminders.list', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [expect.objectContaining({ state: 'failing', attempts: 10 })],
  });
});

test('it lets the owner recover a failing reminder with reschedule', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Return the ladder', dueAtMs: t0 + 1 });

  ctx.receiver.mode = 'throw-after-write';

  await ctx.runWorkers();

  ctx.receiver.mode = 'accept';

  await ctx
    .owner()
    .call('reminders.reschedule', { reminderID: set.reminderID, dueAtMs: t0 + 5000 });

  ctx.clock.advance(5000);

  await ctx.runWorkers();

  const reminders = await ctx.readReminders('all');

  expect(reminders).toStrictEqual([
    expect.objectContaining({ state: 'delivered', dueAtMs: t0 + 5000 }),
  ]);
});

test('it lets the owner stop a failing reminder with cancel, and the reminder never comes back', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Return the ladder', dueAtMs: ctx.clock.now() + 1 });

  ctx.receiver.mode = 'throw-after-write';

  await ctx.runWorkers();
  await ctx.owner().call('reminders.cancel', { reminderID: set.reminderID });

  ctx.receiver.mode = 'accept';

  ctx.clock.advance(3_600_000);

  await ctx.runWorkers();

  const reminders = await ctx.readReminders('all');

  expect(ctx.receiver.offered).toHaveLength(1);
  expect(reminders).toStrictEqual([expect.objectContaining({ state: 'cancelled' })]);
});

test('it delivers a reminder set before a restart once after it, and not again after the next', async () => {
  const ctx = await setupTest();

  const set = await ctx.setReminder({
    text: 'Renew the passport',
    dueAtMs: ctx.clock.now() + 60_000,
  });

  await ctx.restart();

  ctx.clock.advance(60_000);

  await ctx.runWorkers();
  await ctx.restart();
  await ctx.runWorkers();

  expect(ctx.receiver.offered).toStrictEqual([`reminders/${set.occurrenceID}`]);
});

test('it delivers a reminder that came due while stopped once after the restart', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const set = await ctx.setReminder({ text: 'Renew the passport', dueAtMs: t0 + 60_000 });

  ctx.clock.advance(3_600_000);

  await ctx.restart();
  await ctx.runWorkers();

  const reminders = await ctx.readReminders('all');

  expect(reminders).toStrictEqual([
    expect.objectContaining({
      reminderID: set.reminderID,
      state: 'delivered',
      dueAtMs: t0 + 60_000,
    }),
  ]);
});

test('it erases a delivered reminder and its message on forget, and leaves other messages', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Pay the plumber 7f3a', dueAtMs: ctx.clock.now() + 1 });

  await ctx.runWorkers();
  await ctx.owner().call('conversation.post', { text: 'Unrelated note' });

  const result = await ctx.owner().call('reminders.forget', { reminderID: set.reminderID });
  const reminders = await ctx.readReminders('all');
  const messages = await ctx.readMessages();

  const storeText = ctx.readStoreText();

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'forgotten' } });

  expect({ reminders, messages }).toStrictEqual({
    reminders: [],
    messages: [
      expect.objectContaining({ state: 'forgotten' }),
      expect.objectContaining({ state: 'present', text: 'Unrelated note' }),
    ],
  });

  expect(storeText).not.toContain('Pay the plumber 7f3a');
});

test('it erases the retry reasons scheduling kept for a forgotten reminder', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Pay the plumber', dueAtMs: ctx.clock.now() + 1 });

  ctx.receiver.mode = 'wait';

  await ctx.runWorkers();

  ctx.receiver.mode = 'throw-after-write';

  ctx.clock.advance(60_000);

  await ctx.runWorkers();
  await ctx.owner().call('reminders.forget', { reminderID: set.reminderID });

  const timerEvents = ctx
    .readHistory()
    .filter(
      (event) =>
        event.kind.startsWith('scheduling.') &&
        event.subject.id === `reminders/${set.occurrenceID}`,
    )
    .map((event) => [event.kind, event.payload.kind]);

  expect(timerEvents).toStrictEqual([
    ['scheduling.set', 'erased'],
    ['scheduling.deferred', 'erased'],
    ['scheduling.deferred', 'erased'],
    ['scheduling.cancelled', 'erased'],
  ]);
});

test('it keeps a forgotten delivered reminder and its message gone after every projection rebuilds', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Pay the plumber', dueAtMs: ctx.clock.now() + 1 });

  await ctx.runWorkers();
  await ctx.owner().call('reminders.forget', { reminderID: set.reminderID });
  await ctx.rebuild();

  const reminders = await ctx.readReminders('all');
  const messages = await ctx.readMessages();

  expect({ reminders, messages }).toStrictEqual({
    reminders: [],
    messages: [expect.objectContaining({ state: 'forgotten' })],
  });
});

test('it never delivers a forgotten pending reminder, even after every projection rebuilds', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Pay the plumber', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx.owner().call('reminders.forget', { reminderID: set.reminderID });
  await ctx.rebuild();

  ctx.clock.advance(60_000);

  await ctx.runWorkers();

  const reminders = await ctx.readReminders('all');
  const messages = await ctx.readMessages();

  expect(ctx.receiver.offered).toStrictEqual([]);
  expect({ reminders, messages }).toStrictEqual({ reminders: [], messages: [] });
});

test('it answers a second forget with not-found', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Pay the plumber', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx.owner().call('reminders.forget', { reminderID: set.reminderID });

  const result = await ctx.owner().call('reminders.forget', { reminderID: set.reminderID });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'not-found' } });
});

test('it shows an actor that is not the owner only its own reminders', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({ text: 'Owner only', dueAtMs: ctx.clock.now() + 60_000 });

  await ctx
    .assistant()
    .call('reminders.set', { text: 'Assistant note', dueAtMs: ctx.clock.now() + 60_000 });

  const result = await ctx.assistant().call('reminders.list', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [expect.objectContaining({ text: 'Assistant note' })],
  });
});

test('it answers not-found when an actor that is not the owner cancels the owner reminder', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Owner only', dueAtMs: ctx.clock.now() + 60_000 });
  const result = await ctx.assistant().call('reminders.cancel', { reminderID: set.reminderID });

  expect(result).toStrictEqual({ kind: 'done', value: { kind: 'not-found' } });
});

test('it reproduces the same reminders when every projection rebuilds from the log', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  await ctx.setReminder({ text: 'One', dueAtMs: t0 + 1 });
  await ctx.setReminder({ text: 'Two', dueAtMs: t0 + 60_000 });

  const cancelled = await ctx.setReminder({ text: 'Three', dueAtMs: t0 + 120_000 });

  await ctx.owner().call('reminders.cancel', { reminderID: cancelled.reminderID });
  await ctx.runWorkers();

  const before = await ctx.readReminders('all');

  await ctx.rebuild();

  const after = await ctx.readReminders('all');

  expect(after).toStrictEqual(before);
});

test('it keeps the newer wait reason, live and after a rebuild, when an older wait event is erased', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({ text: 'Stretch', dueAtMs: ctx.clock.now() + 1 });

  ctx.receiver.mode = 'wait';
  ctx.receiver.waitReason = 'in a meeting';

  await ctx.runWorkers();

  ctx.receiver.waitReason = 'asleep';

  ctx.clock.advance(60_000);

  await ctx.runWorkers();

  const olderWait = ctx.readHistory().find((event) => event.kind === 'reminders.waiting');

  await ctx.owner().call('eraser.erase-event', { eventID: olderWait?.eventID ?? 'missing' });

  const live = await ctx.readReminders('all');

  await ctx.rebuild();

  const replayed = await ctx.readReminders('all');

  expect({ live, replayed }).toStrictEqual({
    live: [expect.objectContaining({ state: 'waiting', attempts: 2, lastReason: 'asleep' })],
    replayed: live,
  });
});

test('it rolls back what a receiver wrote before it answered wait, and posts once when it accepts', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({ text: 'Sort the spare buttons', dueAtMs: ctx.clock.now() + 1 });

  ctx.receiver.mode = 'write-then-wait';

  await ctx.runWorkers();

  const messagesWhileWaiting = await ctx.readMessages();

  ctx.receiver.mode = 'accept';

  ctx.clock.advance(60_000);

  await ctx.runWorkers();

  const messages = await ctx.readMessages();

  expect(messagesWhileWaiting).toStrictEqual([]);

  expect(messages).toStrictEqual([
    expect.objectContaining({ state: 'present', text: 'Sort the spare buttons' }),
  ]);
});

test.each([0, -1])('it refuses a reminder due at %d ms with in-the-past', async (dueAtMs) => {
  const ctx = await setupTest();
  const result = await ctx.owner().call('reminders.set', { text: 'Stretch', dueAtMs });

  expect(result).toStrictEqual({
    kind: 'done',
    value: { kind: 'in-the-past', nowMs: ctx.clock.now() },
  });
});

test('it refuses a reschedule to 0 ms with in-the-past', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Stretch', dueAtMs: ctx.clock.now() + 60_000 });

  const result = await ctx
    .owner()
    .call('reminders.reschedule', { reminderID: set.reminderID, dueAtMs: 0 });

  expect(result).toStrictEqual({
    kind: 'done',
    value: { kind: 'in-the-past', nowMs: ctx.clock.now() },
  });
});

test('it keeps reminder text, wait reasons and error text out of every store file, and reads them back through list', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({ text: 'Water the ferns q9z-text', dueAtMs: ctx.clock.now() + 1 });
  await ctx.setReminder({ text: 'Oil the hinge q9z-text', dueAtMs: ctx.clock.now() + 1 });

  ctx.receiver.mode = 'wait';
  ctx.receiver.waitReason = 'in a meeting q9z-reason';

  await ctx.runWorkers();

  ctx.receiver.mode = 'throw-after-write';
  ctx.receiver.failText = 'inbox crashed q9z-error';

  ctx.clock.advance(60_000);

  await ctx.runWorkers();

  const storeText = ctx.readStoreText();

  const reminders = await ctx.readReminders('all');

  expect(storeText).not.toMatch(/q9z/u);

  expect(reminders.map((reminder) => [reminder.text, reminder.lastReason])).toIncludeSameMembers([
    ['Water the ferns q9z-text', 'inbox crashed q9z-error'],
    ['Oil the hinge q9z-text', 'inbox crashed q9z-error'],
  ]);
});

test('it fails the list, naming the reminder, when a reminder text event is damaged', async () => {
  const ctx = await setupTest();
  const set = await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 60_000 });

  const setEvent = ctx.readHistory().find((event) => event.kind === 'reminders.set');

  await ctx.damageEvent(setEvent?.eventID ?? 'missing');

  const result = await ctx.owner().call('reminders.list', {});

  expect(result).toStrictEqual({ kind: 'failed', reason: expect.stringContaining(set.reminderID) });
});

test('it records a failing delivery, and offers nothing, when a reminder text event is damaged', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({ text: 'Water the ferns', dueAtMs: ctx.clock.now() + 1 });

  const setEvent = ctx.readHistory().find((event) => event.kind === 'reminders.set');

  await ctx.damageEvent(setEvent?.eventID ?? 'missing');
  await ctx.runWorkers();

  const kinds = ctx
    .readHistory()
    .filter((event) => event.subject.type === 'reminder')
    .map((event) => event.kind);

  expect(ctx.receiver.offered).toStrictEqual([]);
  expect(kinds).toStrictEqual(['reminders.set', 'reminders.delivery-failed']);
});

test('it keeps a receipt that echoes the reminder text out of every store file, and reads it back through list', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({ text: 'Feed the fish r7k', dueAtMs: ctx.clock.now() + 1 });

  ctx.receiver.mode = 'accept-with-text-receipt';

  await ctx.runWorkers();

  const storeText = ctx.readStoreText();

  const reminders = await ctx.readReminders('all');

  expect(storeText).not.toContain('Delivered: Feed the fish r7k');

  expect(reminders).toStrictEqual([
    expect.objectContaining({ state: 'delivered', receipt: 'Delivered: Feed the fish r7k' }),
  ]);
});
