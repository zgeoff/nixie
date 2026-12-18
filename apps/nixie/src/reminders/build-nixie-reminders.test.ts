import { expect, test } from 'bun:test';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { buildIdleConversation } from '@heynixie/conversation/test-utils';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { timer, timers } from '@heynixie/timers';
import type { DueTime } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { buildNixieReminders } from './build-nixie-reminders.ts';

interface ReminderInput {
  readonly text: string;
  readonly dueAtMs: number;
}

interface JobsScope {
  readonly name: 'jobs';
  readonly tables: object;
  readonly subjects: never;
}

async function setupTest() {
  const idle = buildIdleConversation();
  const jobs: DueTime[] = [];

  const wired = buildNixieReminders({
    homeThreadID: CONVERSATION_THREAD_ID,
    seesAll: (actor) => actor.id === 'owner',
  });

  // Another feature with timers of its own, as the tasks feature has.
  const kit = defineFeature<object>()({
    name: 'jobs',
    subjects: {},
    migrations: [],
    uses: {
      due: timer<JobsScope>((_tx, due) => {
        jobs.push(due);

        return Promise.resolve();
      }),
    },
  });

  const other = kit.feature({ operations: {} });

  const testHost = await startTestHost({
    features: [...wired.features, idle.talk.feature, other],
    services: [...idle.services, timers()],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const owner = testHost.capability();

  await testHost.runWorker('conversation.home');

  return {
    jobs,
    clock: testHost.clock,
    runScheduler: () => testHost.runWorker('timers.due-timers'),
    setReminder: (input: ReminderInput) => owner.act('reminders.set', input),
    setJobTimer: (dueAtMs: number) =>
      testHost.write(other, (tx) => kit.uses.due.at(tx.wired, { key: 'a', dueAtMs, payload: {} })),
    readConversation: async () => {
      const read = await owner.act('conversation.read', {});

      invariant(read.kind === 'done', 'the owner reads the conversation');

      return read.value;
    },
  };
}

test('it delivers a due reminder to the conversation once through the timers service', async () => {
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

test("it runs another feature's timer through the same timers service", async () => {
  const ctx = await setupTest();

  await ctx.setJobTimer(Date.parse('2026-12-16T09:05:00.000Z'));

  ctx.clock.advance(5 * 60_000);

  await ctx.runScheduler();

  expect(ctx.jobs).toStrictEqual([
    {
      key: 'a',
      dueAtMs: Date.parse('2026-12-16T09:05:00.000Z'),
      attempt: 1,
      payload: {},
      missed: 0,
    },
  ]);
});

test('it refuses to start the reminders when the plan turns no timers service on', async () => {
  const idle = buildIdleConversation();

  const wired = buildNixieReminders({
    homeThreadID: CONVERSATION_THREAD_ID,
    seesAll: () => true,
  });

  const started = startTestHost({
    features: [...wired.features, idle.talk.feature],
    services: idle.services,
  });

  await expect(started).rejects.toThrow(
    /reminders uses the service timers, which the plan does not turn on/u,
  );
});
