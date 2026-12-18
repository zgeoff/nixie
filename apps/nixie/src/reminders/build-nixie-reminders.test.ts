import { expect, test } from 'bun:test';
import { conversation } from '@heynixie/conversation';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { Due } from '@heynixie/scheduling';
import invariant from 'tiny-invariant';
import { buildNixieReminders } from './build-nixie-reminders.ts';

interface ReminderInput {
  readonly text: string;
  readonly dueAtMs: number;
}

async function setupTest() {
  const inbox = conversation();
  const jobs: Due[] = [];

  const wired = buildNixieReminders({
    deliver: inbox.deliverFrom('reminders'),
    seesAll: (actor) => actor.id === 'owner',
    handlers: {
      jobs: (_tx, due) => {
        jobs.push(due);

        return Promise.resolve({ kind: 'done' });
      },
    },
  });

  // A feature that only lends the test a write transaction, as another topic's feature would.
  const other = defineFeature<object>()({ name: 'other', subjects: {}, migrations: [] }).feature({
    operations: {},
  });

  const testHost = await startTestHost({
    features: [...wired.features, inbox.feature, other],
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const owner = testHost.capability();

  return {
    jobs,
    clock: testHost.clock,
    runScheduler: () => testHost.runWorker('scheduling.due-timers'),
    setReminder: (input: ReminderInput) => owner.act('reminders.set', input),
    setJobTimer: (dueAtMs: number) =>
      testHost.write(other, (tx) =>
        wired.timers.at(tx.wired, { key: 'jobs/a', topic: 'jobs', dueAtMs, payload: {} }),
      ),
    readConversation: async () => {
      const read = await owner.act('conversation.read', {});

      invariant(read.kind === 'done', 'the owner reads the conversation');

      return read.value;
    },
  };
}

test('it delivers a due reminder to the conversation once through the one scheduler', async () => {
  const ctx = await setupTest();

  await ctx.setReminder({
    text: 'Water the ferns',
    dueAtMs: Date.parse('2026-12-16T09:05:00.000Z'),
  });

  ctx.clock.advance(5 * 60_000);

  await ctx.runScheduler();
  await ctx.runScheduler();

  const messages = await ctx.readConversation();

  expect(messages).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: Date.parse('2026-12-16T09:05:00.000Z'),
      author: { kind: 'sender', sender: 'reminders' },
      state: 'present',
      text: 'Water the ferns',
    },
  ]);
});

test("it runs another topic's timer through the same scheduler", async () => {
  const ctx = await setupTest();

  await ctx.setJobTimer(Date.parse('2026-12-16T09:05:00.000Z'));

  ctx.clock.advance(5 * 60_000);

  await ctx.runScheduler();

  expect(ctx.jobs).toStrictEqual([
    {
      key: 'jobs/a',
      topic: 'jobs',
      dueAtMs: Date.parse('2026-12-16T09:05:00.000Z'),
      attempt: 1,
      payload: {},
      missed: 0,
    },
  ]);
});

test('it refuses a handler for the reminders topic, which the reminders feature handles', () => {
  const inbox = conversation();

  expect(() =>
    buildNixieReminders({
      deliver: inbox.deliverFrom('reminders'),
      seesAll: () => true,
      handlers: { reminders: () => Promise.resolve({ kind: 'done' }) },
    }),
  ).toThrowWithMessage(RangeError, /leave the reminders topic out of handlers/u);
});
