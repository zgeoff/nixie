import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestDistribution } from '@heynixie/test-distribution';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createReminders } from '../create-reminders.ts';
import { reminderDue } from './reminder-due.ts';

async function setupTest() {
  const controls = { addressed: true, patioAvailable: true, failAfterWrite: false };
  const notices: string[] = [];

  const current: {
    read: () => Promise<unknown>;
    open: () => Promise<void>;
    readToolInput: () => unknown;
  } = {
    read: () => Promise.resolve<unknown>(null),
    open: () => Promise.resolve(),
    readToolInput: () => null,
  };

  const ctx = await startTestDistribution(
    (given) => {
      const bench = buildBench({});

      const kit = defineFeature<object>()({
        name: 'postbox',
        subjects: {
          thread: { shortIDPrefix: 'pbt', forget: 'plain' },
        },
        migrations: [],
        uses: { messages: threads.messages.use({ due: reminderDue }) },
      });

      const feature = kit.feature({ operations: {} });

      const reminders = createReminders({
        threadID: given.threadID,
        readZone: given.readZone,
        notify: (_wired, name) => {
          notices.push(name);

          return Promise.resolve();
        },
        ...(controls.addressed
          ? {
              addressing: {
                threadSubjectType: 'postbox.thread',
                readLegacyDestination: () => Promise.resolve({ threadID: 'porch' }),
                readThreadUnavailable: (_wired, threadID) => {
                  const reason =
                    threadID === 'porch' || (threadID === 'patio' && controls.patioAvailable)
                      ? null
                      : 'That thread is unavailable.';

                  return Promise.resolve(reason);
                },
                deliver: async (wired, delivery) => {
                  const inboxID = delivery.threadID === 'porch' ? given.threadID : 'patio-inbox';

                  const result = await kit.uses.messages.deliver(wired, inboxID, 'due', {
                    key: delivery.key,
                    value: delivery.value,
                    dueAtMs: delivery.dueAtMs,
                    wake: true,
                  });

                  invariant(result.kind === 'accepted', 'the intended inbox accepted the reminder');

                  if (controls.failAfterWrite) {
                    controls.failAfterWrite = false;
                    throw new Error('interrupted while recording a due note');
                  }
                },
              },
            }
          : {}),
      });

      current.read = () =>
        ctx.kernel.host.readPorts(async (wired) => {
          const notes = async (inboxID: string) => {
            const messages = await given.threads.readRecord(wired, inboxID, { limit: 20 });

            return messages.flatMap((message) => {
              const value =
                message.state === 'present' ? reminderDue.value.safeParse(message.value) : null;

              return value?.success === true ? [{ ...value.data, dueAtMs: message.dueAtMs }] : [];
            });
          };

          return {
            porch: await notes(given.threadID),
            patio: await notes('patio-inbox'),
          };
        });

      current.open = () =>
        ctx.kernel.host.writePorts(async (wired) => {
          await bench.work.open(wired, { id: 'patio-inbox', cause: [] });
        });

      current.readToolInput = () => ctx.kernel.capability().findListing('reminders.set')?.input;

      return { features: [reminders.feature, feature, bench.feature] as const };
    },
    { startsAt: '2030-04-03T08:00:00Z' },
  );

  await current.open();

  return {
    ...ctx,
    controls,
    notices,
    readNotes: () => current.read(),
    readToolInput: () => current.readToolInput(),
  };
}

test('it advertises exactly the required words, time and thread when setting a reminder', async () => {
  const ctx = await setupTest();

  const schema = z
    .object({ properties: z.record(z.string(), z.unknown()), required: z.array(z.string()) })
    .parse(ctx.readToolInput());

  expect({ properties: Object.keys(schema.properties), required: schema.required }).toStrictEqual({
    properties: ['name', 'note', 'when', 'threadID'],
    required: ['name', 'note', 'when', 'threadID'],
  });
});

test('it rejects a new reminder without an existing destination before asking for approval', async () => {
  const ctx = await setupTest();

  ctx.hold('reminders.set');

  const result = await ctx.assistant.attempt('reminders.set', {
    name: 'Grapes',
    note: 'Check the vines.',
    when: { at: Date.parse('2030-04-03T10:00:00Z') },
  });

  expect({ result, cards: await ctx.readOpenCards() }).toStrictEqual({
    result: {
      kind: 'invalid',
      issues: [
        { path: ['threadID'], message: 'Pass the ID of an existing thread from threads_list.' },
      ],
    },
    cards: [],
  });
});

test('it refuses to set a reminder for an unavailable thread', async () => {
  const ctx = await setupTest();

  ctx.controls.patioAvailable = false;

  const result = await ctx.owner.attempt('reminders.set', {
    name: 'Grapes',
    note: 'Check the vines.',
    when: { at: Date.parse('2030-04-03T10:00:00Z') },
    threadID: 'patio',
  });

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: ['threadID'], message: 'That thread is unavailable.' }],
  });
});

test('it rolls back a failed write and delivers a late reminder once to its thread after restart', async () => {
  const ctx = await setupTest();

  const dueAtMs = Date.parse('2030-04-03T10:00:00Z');

  const set = await ctx.assistant.act('reminders.set', {
    name: 'Pump',
    note: 'Check the seal.',
    when: { at: dueAtMs },
    threadID: 'patio',
  });

  await ctx.owner.act('reminders.edit', { reminderID: set.reminderID, note: 'Check the gasket.' });

  ctx.controls.failAfterWrite = true;

  await ctx.advanceTo(dueAtMs);

  const rolledBack = await ctx.readNotes();

  await ctx.restart();
  await ctx.advanceTo(dueAtMs + 120_000);
  await ctx.restart();

  const listed = await ctx.owner.act('reminders.list', {});

  expect({ rolledBack, notes: await ctx.readNotes(), notices: ctx.notices, listed }).toStrictEqual({
    rolledBack: { porch: [], patio: [] },
    notes: {
      porch: [],
      patio: [
        {
          name: 'Pump',
          note: 'Check the gasket.',
          dueAtMs,
          setFor: 'Wed 3 Apr, 10:00, UTC',
          late: '2 min',
        },
      ],
    },
    notices: ['Pump'],
    listed: {
      reminders: [
        {
          reminderID: set.reminderID,
          name: 'Pump',
          note: 'Check the gasket.',
          timing: 'once on Wed 3 Apr 2030 at 10:00 (UTC)',
          state: 'delivered',
          threadID: 'patio',
          nextAtMs: null,
          cameAtMs: [dueAtMs + 120_000],
        },
      ],
      next: null,
    },
  });
});

test('it holds a repeat across restart when its thread is unavailable at the due time', async () => {
  const ctx = await setupTest();

  const set = await ctx.owner.act('reminders.set', {
    name: 'Roof',
    note: 'Read the rain gauge.',
    when: { schedule: { repeat: { frequency: 'daily', at: ['10:00'] } } },
    threadID: 'patio',
  });

  ctx.controls.patioAvailable = false;

  await ctx.advanceTo('2030-04-03T10:00:00Z');
  await ctx.restart();

  ctx.controls.patioAvailable = true;

  await ctx.advanceTo('2030-04-04T10:00:00Z');

  const listed = await ctx.owner.act('reminders.list', {});

  expect({ notes: await ctx.readNotes(), notices: ctx.notices, listed }).toStrictEqual({
    notes: { porch: [], patio: [] },
    notices: [],
    listed: {
      reminders: [
        {
          reminderID: set.reminderID,
          name: 'Roof',
          note: 'Read the rain gauge.',
          timing: expect.any(String),
          state: 'held',
          heldReason: 'That thread is unavailable.',
          threadID: 'patio',
          nextAtMs: null,
          cameAtMs: [],
        },
      ],
      next: null,
    },
  });
});

test('it directs you to an available thread when you try to edit a held reminder', async () => {
  const ctx = await setupTest();

  const set = await ctx.owner.act('reminders.set', {
    name: 'Vines',
    note: 'Check the trellis.',
    when: { at: Date.parse('2030-04-03T10:00:00Z') },
    threadID: 'patio',
  });

  ctx.controls.patioAvailable = false;

  await ctx.advanceTo('2030-04-03T10:00:00Z');

  const edited = await ctx.owner.attempt('reminders.edit', {
    reminderID: set.reminderID,
    note: 'Check the ties.',
  });

  expect(edited).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'held',
      sentence: 'That reminder is held. Cancel it and set a new reminder in an available thread.',
    },
  });
});

test('it delivers installed reminders to their original destination while a legacy request creates nothing', async () => {
  const ctx = await setupTest();

  ctx.controls.addressed = false;

  await ctx.restart();

  const dueAtMs = Date.parse('2030-04-03T10:00:00Z');

  await ctx.owner.act('reminders.set', {
    name: 'Gauge',
    note: 'Check the meter.',
    when: { at: dueAtMs },
  });

  ctx.hold('reminders.set');

  await ctx.assistant.attempt('reminders.set', {
    name: 'Vent',
    note: 'Open the vent.',
    when: { at: dueAtMs },
  });

  ctx.controls.addressed = true;

  await ctx.restart();

  const [card] = await ctx.readOpenCards();

  invariant(card, 'the original request still waits for approval');

  await ctx.answerCard(card, { choice: 'approve' });
  await ctx.advanceTo(dueAtMs);

  const notes = await ctx.readNotes();

  expect(notes).toStrictEqual({
    porch: [
      { name: 'Gauge', note: 'Check the meter.', dueAtMs, setFor: expect.any(String), late: null },
    ],
    patio: [],
  });
});

test('it rechecks the destination when a pending reminder is approved', async () => {
  const ctx = await setupTest();

  ctx.hold('reminders.set');

  await ctx.assistant.attempt('reminders.set', {
    name: 'Heater',
    note: 'Check the pilot light.',
    when: { at: Date.parse('2030-04-03T10:00:00Z') },
    threadID: 'patio',
  });

  const [card] = await ctx.readOpenCards();

  invariant(card);

  ctx.controls.patioAvailable = false;

  await ctx.answerCard(card, { choice: 'approve' });

  const listed = await ctx.owner.act('reminders.list', {});

  expect(listed).toStrictEqual({ reminders: [], next: null });
});
