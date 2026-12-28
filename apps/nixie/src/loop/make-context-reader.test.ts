import { expect, onTestFinished, test } from 'bun:test';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import type { SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { InputOf } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { NixieOperations } from '../start/build-nixie-features.ts';
import { makeContextReader } from './make-context-reader.ts';
import { startAssistantTestHost } from './test-utils/start-assistant-test-host.ts';

interface When {
  readonly on: string;
  readonly match: z.infer<ReturnType<typeof z.json>>;
}

interface Kind {
  readonly ongoing?: boolean;
}

interface Held {
  readonly only?: SubjectRef;
}

async function setupTest(
  startAt: string,
  replies: readonly ScriptedReply[] = Array.from({ length: 12 }, () => ({ text: 'Noted.' })),
) {
  const testHost = await startAssistantTestHost(replies, {
    startAtMs: Date.parse(startAt),
    isClockStill: true,
    isStoreInMemory: true,
    homeZone: 'Australia/Sydney',
  });

  const you = testHost.nixie.you;

  const readTexts = async () => {
    const read = await you.act('conversation.read', {});

    invariant(read.kind === 'done', `the read ended ${read.kind}`);

    return read.value.map((message) => (message.state === 'present' ? message.text : null));
  };

  const readTasks = async () => {
    const listed = await you.act('tasks.list', { include: 'all' });

    invariant(listed.kind === 'done', `the task list ended ${listed.kind}`);

    return listed.value.tasks;
  };

  return {
    readTexts,
    script: testHost.scripted.push,

    // The fields of a tool, as the model's newest request names them.
    readToolFields: (name: string) => {
      const tool = testHost.scripted.requests.at(-1)?.tools.find((one) => one.name === name);
      const schema = z.looseObject({ properties: z.record(z.string(), z.unknown()) });

      return Object.keys(schema.parse(tool?.inputSchema).properties);
    },

    // What the newest request for the task of this name says.
    readInputOf: (name: string) => {
      const request = testHost.scripted.requests.findLast((one) => one.system.includes(name));

      return JSON.stringify(request?.messages);
    },

    // Picks a reply of the script for the task of this name, or for every other thread.
    isFor: (name: string) => (request: ModelRequest) => request.system.includes(name),
    isNotFor: (name: string) => (request: ModelRequest) => !request.system.includes(name),

    // The short ID of the one task that a result showed the model.
    readTaskShortID: () => {
      const shown = /tsk_[a-z0-9]{4}/u.exec(
        JSON.stringify(testHost.scripted.requests.at(-1)?.messages),
      );

      invariant(shown !== null, 'the model read a task');

      return shown[0];
    },

    // Each request's messages, one line each.
    readRequests: () =>
      testHost.scripted.requests.map((request) =>
        request.messages.map((message) => JSON.stringify(message)),
      ),
    countRequestsFor: (name: string) =>
      testHost.scripted.requests.filter((request) => request.system.includes(name)).length,

    // Posts from a device in a zone, and returns once the model has answered.
    post: async (text: string, zone: string) => {
      const before = await readTexts();
      const posted = await you.act('conversation.post', { text, zone });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      await waitFor(async () => {
        const after = await readTexts();

        expect(after).toHaveLength(before.length + 2);
      });
    },
    messageTask: async (taskID: InputOf<NixieOperations['tasks.post']>['to'], zone: string) => {
      const sent = await you.act('tasks.post', { to: taskID, text: 'Start by the wall.', zone });

      invariant(sent.kind === 'done', `the message ended ${sent.kind}`);
    },
    createTask: async (name: string, when: When, more: Kind = {}) => {
      const created = await you.act('tasks.create', {
        name,
        brief: 'Say how the beds look.',
        when,
        actions: when.on === 'conversation.quiet' ? ['conversation.quiet'] : [],
        ...more,
      });

      invariant(created.kind === 'done', `the create ended ${created.kind}`);

      return created.value.taskID;
    },
    setReminder: async (text: string, at: string) => {
      const set = await you.act('reminders.set', {
        name: 'Errand',
        note: text,
        when: { at: Date.parse(at) },
      });

      invariant(set.kind === 'done', `the reminder ended ${set.kind}`);
    },

    // Puts the conversation on a key whose last day is given.
    useKeyUntil: async (lastDay: string) => {
      const connected = await you.act('models.connect', {
        provider: 'openrouter',
        key: 'the-orchard-key',
        lastDay,
      });

      const chosen = await you.act('models.choose', {
        conversation: { provider: 'openrouter', model: 'anthropic/claude-haiku-5.5' },
      });

      invariant(
        connected.kind === 'done' && chosen.kind === 'done',
        `the connect ended ${connected.kind}, and the choice ${chosen.kind}`,
      );
    },
    pause: (input: Held) => you.act('kernel.pause', input),
    resume: (input: Held) => you.act('kernel.resume', input),
    advanceTo: (at: string) => {
      testHost.advanceClock(Date.parse(at) - testHost.clock.now());
    },
    readNow: async () => {
      const now = await you.act('time.now', {});

      invariant(now.kind === 'done', `the time read ended ${now.kind}`);

      return [now.value.local, now.value.timeZone, now.value.timeZoneFrom];
    },
    readNextTimes: async () => {
      const tasks = await readTasks();

      return tasks.map((task) =>
        task.nextAtMs === null ? null : new Date(task.nextAtMs).toISOString(),
      );
    },
  };
}

test("it follows the user's newest message to another zone, and rewrites nothing it sent the model", async () => {
  const ctx = await setupTest('2027-06-01T00:00:00Z');
  const home = await ctx.readNow();

  await ctx.createTask('Look at the beds', {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  await ctx.post('The figs are ripe.', 'Asia/Tokyo');

  ctx.advanceTo('2027-06-01T00:05:00Z');

  await ctx.post('I landed.', 'Europe/Lisbon');

  ctx.advanceTo('2027-06-01T00:10:00Z');

  await waitFor(async () => {
    const nextTimes = await ctx.readNextTimes();

    expect(nextTimes).toStrictEqual(['2027-06-01T08:00:00.000Z']);
  });

  await ctx.post('Good night.', 'Europe/Lisbon');

  const away = await ctx.readNow();

  const sent = ctx.readRequests();
  const last = sent.at(-1) ?? [];

  expect({
    home,
    away,
    isKept: sent.map((lines) => lines.join('\n') === last.slice(0, lines.length).join('\n')),
    cities: ['Sydney', 'Tokyo', 'Lisbon'].filter((city) => last.join('\n').includes(`, ${city}`)),
  }).toStrictEqual({
    home: ['2027-06-01T10:00:00+10:00', 'Australia/Sydney', 'settings'],
    away: ['2027-06-01T01:10:00+01:00', 'Europe/Lisbon', 'message'],
    isKept: [true, true, true],
    cities: ['Tokyo', 'Lisbon'],
  });
});

test('it passes over a daily time that a day off held too long, and brings a reminder late', async () => {
  // Sydney is 10 hours ahead, so this is 01:00 there.
  const ctx = await setupTest('2027-05-31T15:00:00Z');

  await ctx.createTask('Look at the beds', {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'daily', at: ['03:00'] } } },
  });

  await ctx.setReminder('Call the plumber', '2027-06-01T02:00:00Z');

  ctx.advanceTo('2027-05-31T16:00:00Z');

  await ctx.pause({});

  ctx.advanceTo('2027-06-01T10:00:00Z');

  const during = await ctx.readTexts();

  await ctx.resume({});

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toContain(
      'Reminder: Call the plumber\nName: Errand\nIt was set for Tue 1 Jun, 12:00, Sydney, and came 8 h late.',
    );
  });

  await waitFor(async () => {
    const nextTimes = await ctx.readNextTimes();

    expect(nextTimes).toStrictEqual(['2027-06-01T17:00:00.000Z']);
  });

  expect({ during, runs: ctx.countRequestsFor('Look at the beds') }).toStrictEqual({
    during: [],
    runs: 0,
  });
});

test('it runs a task that you resumed alone at its time in a pause, and no other', async () => {
  const ctx = await setupTest('2027-05-31T15:00:00Z');

  const taskID = await ctx.createTask('Look at the beds', {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'daily', at: ['03:00'] } } },
  });

  await ctx.createTask('Sweep the path', {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'daily', at: ['03:00'] } } },
  });

  await ctx.pause({});
  await ctx.resume({ only: { type: 'tasks.task', id: taskID } });

  ctx.advanceTo('2027-05-31T17:00:00Z');

  await waitFor(() => {
    expect(ctx.countRequestsFor('Look at the beds')).toBe(1);
  });

  expect(ctx.countRequestsFor('Sweep the path')).toBe(0);
});

test('it brings a reminder while the conversation alone is paused', async () => {
  const ctx = await setupTest('2027-05-31T15:00:00Z');

  await ctx.setReminder('Call the plumber', '2027-05-31T16:00:00Z');
  await ctx.pause({ only: { type: 'threads.thread', id: 'conversation' } });

  ctx.advanceTo('2027-05-31T16:00:00Z');

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toStrictEqual([
      'Reminder: Call the plumber\nName: Errand\nIt was set for Tue 1 Jun, 02:00, Sydney.',
    ]);
  });
});

test('it finds the quiet window of the zone the user moved to, though it opens earlier', async () => {
  const ctx = await setupTest('2027-06-01T10:00:00Z');

  await ctx.post('The figs are ripe.', 'Europe/Lisbon');

  await ctx.createTask('Look at the beds', {
    on: 'conversation.quiet',
    match: { from: '01:00', to: '05:00', quietMinutes: 30 },
  });

  ctx.advanceTo('2027-06-01T10:05:00Z');

  await ctx.post('I landed.', 'Asia/Tokyo');

  // 01:00 in Tokyo, and 17:00 in Lisbon.
  ctx.advanceTo('2027-06-01T16:00:00Z');

  await waitFor(() => {
    expect(ctx.countRequestsFor('Look at the beds')).toBe(1);
  });
});

test('it brings no local date again after a journey west, and comes at the time there', async () => {
  const ctx = await setupTest('2027-05-31T23:00:00Z');

  await ctx.post('The figs are ripe.', 'Asia/Tokyo');

  await ctx.createTask('Look at the beds', {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });

  ctx.advanceTo('2027-06-01T00:00:00Z');

  await waitFor(() => {
    expect(ctx.countRequestsFor('Look at the beds')).toBe(1);
  });

  ctx.advanceTo('2027-06-01T07:30:00Z');

  await ctx.post('I landed.', 'Europe/Lisbon');

  ctx.advanceTo('2027-06-01T07:35:00Z');

  await waitFor(async () => {
    const nextTimes = await ctx.readNextTimes();

    expect(nextTimes).toStrictEqual(['2027-06-02T08:00:00.000Z']);
  });

  expect(ctx.countRequestsFor('Look at the beds')).toBe(1);
});

test("it takes the zone of the user's message to a task", async () => {
  const ctx = await setupTest('2027-06-01T00:00:00Z');

  const taskID = await ctx.createTask(
    'Look at the beds',
    {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
    },
    { ongoing: true },
  );

  await ctx.messageTask(taskID, 'Europe/Lisbon');

  const now = await ctx.readNow();

  expect(now).toStrictEqual(['2027-06-01T01:00:00+01:00', 'Europe/Lisbon', 'message']);
});

test('it shows the model no zone to fill in for a message to a task, and keeps yours when the model sends one', async () => {
  const ctx = await setupTest('2027-06-01T00:00:00Z', [
    { toolUses: [{ name: 'tasks_list', input: {} }] },
    { text: 'One task waits.' },
  ]);

  await ctx.createTask(
    'Look at the beds',
    {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
    },
    { ongoing: true },
  );

  await ctx.post('What waits?', 'Asia/Tokyo');

  const fields = ctx.readToolFields('tasks_message');

  ctx.script(
    {
      toolUses: [
        {
          name: 'tasks_message',
          input: { to: ctx.readTaskShortID(), text: 'Start by the wall.', zone: 'Europe/Lisbon' },
        },
      ],
      when: ctx.isNotFor('Look at the beds'),
    },
    { text: 'I told it.', when: ctx.isNotFor('Look at the beds') },
    {
      text: 'I will.',
      when: ctx.isFor('Look at the beds'),
      gate: Promise.withResolvers<void>().promise,
    },
  );

  await ctx.post('Tell it to start by the wall.', 'Asia/Tokyo');

  await waitFor(() => {
    expect(ctx.countRequestsFor('Look at the beds')).toBe(1);
  });

  const now = await ctx.readNow();

  expect({
    fields,
    input: ctx.readInputOf('Look at the beds'),
    now,
  }).toStrictEqual({
    fields: ['to', 'text', 'wake'],
    input: expect.stringContaining('Start by the wall.'),
    now: ['2027-06-01T09:00:00+09:00', 'Asia/Tokyo', 'message'],
  });
});

test('it tells the conversation, and no task, that the key it runs on ends soon', async () => {
  const ctx = await setupTest('2027-06-01T00:00:00Z');

  await ctx.useKeyUntil('2027-06-04');
  await ctx.post('Good morning.', 'Europe/Lisbon');

  await ctx.createTask('Look at the beds', {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'daily', at: ['02:00'] } } },
  });

  ctx.advanceTo('2027-06-01T01:00:00Z');

  await waitFor(() => {
    expect(ctx.countRequestsFor('Look at the beds')).toBe(1);
  });

  const warning = 'The key of OpenRouter works until 2027-06-04.';

  expect({
    conversation: ctx.readRequests()[0]?.join('\n').split(warning).length,
    task: ctx.readInputOf('Look at the beds').includes(warning),
  }).toStrictEqual({ conversation: 2, task: false });
});

test('it reads no context source for a blind review', async () => {
  const readContext = makeContextReader({
    nowMs: () => 0,
    ownerName: 'Kit',
    newID: () => 'tag',

    // A blind review reads neither of these.
    readSkills: () => Promise.reject(new Error('the skills were read')),
    googleStatus: () => Promise.reject(new Error('the Google accounts were read')),
    readWeekLine: () => Promise.resolve('Two moments this week.'),
    readTaskContext: () => Promise.reject(new Error('a blind review has no task')),
    readAllowed: () => Promise.reject(new Error('what the review may do was read')),
    readScope: () => Promise.resolve('blind'),
  });

  const host = await startTestHost({ features: [], actors: [{ id: 'owner', label: 'you' }] });

  onTestFinished(async () => {
    await host.host.stop({ graceMs: 0 });
  });

  const sources = await host.host.readPorts((wired) =>
    readContext(wired, 'conversation', 'conversation-inbox/review'),
  );

  expect(sources).toStrictEqual([]);
});
