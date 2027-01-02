import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import type { When } from '@heynixie/threads';
import { buildChores } from '@heynixie/threads/test-utils';
import { buildTimerBench } from '@heynixie/timers/test-utils';
import { z } from 'zod';
import { createTime } from './create-time.ts';

async function setupTest(startAt: string) {
  const listedWait = z.object({
    triggerID: z.string(),
    match: z.unknown(),
    broken: z.string().nullable(),
  });

  const drawnField = z.object({ value: z.string() });
  const drawn = z.object({ fields: z.array(drawnField) });
  const description = z.object({ value: drawn });
  const cardList = z.array(z.object({ description }));
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  const place: { zone: string; source: 'message' | 'settings' } = {
    zone: 'UTC',
    source: 'message',
  };

  const row = { names: ['time.at', 'time.repeats'] };
  const readZone = () => Promise.resolve(place.zone);

  // Runs as a firing asks whether a wait may hear it, before anything of the firing commits.
  const script: { onFiring?: () => void } = {};
  const installed = { hasTime: true };

  // Each start builds fresh features and services, as a restarted process would.
  let kernelPorts: ReturnType<typeof createKernelPorts>;

  const createAll = () => {
    kernelPorts = createKernelPorts();

    const chores = buildChores();

    const service = threads.create({
      capability: kernelPorts.capability,
      worker: assistant.id,
      isUserMessage: (id) => id === user.id,
      operationsFor: () => {
        script.onFiring?.();

        return installed.hasTime ? row.names : [];
      },
      isKindNamed: () => true,
      wakeLimit: { times: 4 },
    });

    const bench = buildTimerBench(() => running.host, { readZone });

    const time = createTime({
      readZone,
      readZoneSource: () => Promise.resolve(place.source),
    });

    return {
      chores,
      bench,
      time,
      features: [chores.feature, ...(installed.hasTime ? [time.feature] : [])],
      services: [service, bench.service],
    };
  };

  const current = { parts: createAll() };

  // The one operation the user is asked about first, or null for none.
  const held: { operation: string | null } = { operation: null };

  const first = await startTestHost({
    get ports() {
      return kernelPorts;
    },
    features: current.parts.features,
    services: current.parts.services,
    actors: [user, assistant],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === held.operation ? 'ask' : 'allow',
        reason: { text: 'The rules say so.', credits: [] },
      }),
    startMs: Date.parse(startAt),
  });

  const running = { host: first };

  const act = (operation: string, input: unknown) =>
    running.host.capability().actByName(operation, input);

  const setWait = (when: When, threadID = 'chores/a') =>
    act('threads.wait', { when, threadID, windowMinutes: 1 });

  const listWaits = async () => {
    const listed = await act('threads.list-waits', {});

    return z.object({ value: z.array(listedWait) }).parse(listed).value;
  };

  const readCards = async () => {
    const open = await act('kernel.questions', { state: 'open' });

    return z.object({ value: z.array(z.unknown()) }).parse(open).value;
  };

  const hold = async <T>(operation: string, work: () => Promise<T>) => {
    held.operation = operation;

    const result = await work();

    held.operation = null;

    return result;
  };

  const restart = async (next: Partial<typeof installed> = {}) => {
    Object.assign(installed, next);

    current.parts = createAll();

    running.host = await running.host.restart(current.parts.features, current.parts.services);
  };

  await first.write(current.parts.chores.feature, (tx) =>
    current.parts.chores.work.open(tx.wired, { id: 'chores/a', cause: [] }),
  );

  return {
    findListing: (name: string) => running.host.capability().findListing(name),
    place,
    row,
    script,
    act,
    actAsAssistant: (operation: string, input: unknown) =>
      running.host.host
        .capability(assistant, ['time.skip', 'time.postpone'])
        .actByName(operation, input),
    setWait,
    listWaits,

    // Has the thread wait, and returns the ID of the wait.
    create: async (on: 'time.at' | 'time.repeats', match: object): Promise<string> => {
      const set = await setWait({ on, match: z.json().parse(match) });

      return z.object({ value: z.object({ triggerID: z.string() }) }).parse(set).value.triggerID;
    },
    hold: (operation: string, input: unknown) => hold(operation, () => act(operation, input)),
    countOpenCards: async () => {
      const cards = await readCards();

      return cards.length;
    },
    readWait: async (waitID: string) => {
      const waits = await listWaits();

      return waits.find((wait) => wait.triggerID === waitID) ?? null;
    },

    // What the card that asks for the wait says it waits for.
    readAskedWords: async (when: When) => {
      await hold('threads.wait', () => setWait(when));

      const cards = await readCards();

      return cardList
        .parse(cards)
        .flatMap((card) => card.description.value.fields.map((field) => field.value));
    },
    readTimers: () => current.parts.bench.readTimers(),

    // What the thread heard, oldest first.
    readCame: async () => {
      const heard = await running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.chores.readHeard(tx),
      );

      return heard.flat();
    },

    // When each message that the thread got was due.
    readDueTimes: async () => {
      const page = await running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.chores.work.readRecord(tx.wired, 'chores/a', { limit: 10 }),
      );

      return page.map((message) => message.dueAtMs);
    },
    countPending: async () => {
      const lines = await current.parts.bench.readTimers();

      return lines.filter((line) => line.state === 'pending').length;
    },
    runTimers: () => current.parts.bench.run(),

    // Moves the clock to a moment, then the timers look, then the thread steps until they rest.
    passTo: async (at: string) => {
      first.clock.advance(Date.parse(at) - first.clock.now());

      await current.parts.bench.run();
      await running.host.runWorker('threads.chores-1');
    },

    // As passTo, while nixie is off: nothing looks.
    waitTo: (at: string) => {
      first.clock.advance(Date.parse(at) - first.clock.now());
    },
    crash: async () => {
      current.parts = createAll();

      running.host = await running.host.crash(current.parts.features, current.parts.services);
    },
    runWaits: () => running.host.runWorker('threads.waits'),
    restart,
  };
}

test('#time.at fires once at its time, and leaves no wait and no timer', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const waitID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  await ctx.passTo('2027-06-01T08:59Z');

  const before = await ctx.readCame();

  await ctx.passTo('2027-06-01T09:00Z');
  await ctx.passTo('2027-06-02T09:00Z');

  const came = await ctx.readCame();
  const wait = await ctx.readWait(waitID);
  const pending = await ctx.countPending();

  expect({ before, came, wait, pending }).toStrictEqual({
    before: [],
    came: ['time.came {"dueAtMs":1811840400000,"isLate":false,"missed":0}'],
    wait: null,
    pending: 0,
  });
});

test('#time.at fires once after a restart before its time', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const waitID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  await ctx.restart();
  await ctx.passTo('2027-06-01T09:00Z');
  await ctx.restart();
  await ctx.passTo('2027-06-01T09:05Z');

  const came = await ctx.readCame();
  const wait = await ctx.readWait(waitID);

  expect({ came, wait }).toStrictEqual({
    came: ['time.came {"dueAtMs":1811840400000,"isLate":false,"missed":0}'],
    wait: null,
  });
});

test('#time.at fires once after a restart past its time, and says it came late', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const waitID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  ctx.waitTo('2027-06-04T12:00Z');

  await ctx.restart();
  await ctx.passTo('2027-06-04T12:00Z');
  await ctx.passTo('2027-06-04T12:05Z');

  const came = await ctx.readCame();
  const wait = await ctx.readWait(waitID);

  expect({ came, wait }).toStrictEqual({
    came: ['time.came {"dueAtMs":1811840400000,"isLate":true,"missed":0}'],
    wait: null,
  });
});

test('#time.repeats fires at the same local time across a change of the clocks', async () => {
  const ctx = await setupTest('2027-03-26T12:00Z');

  ctx.place.zone = 'Europe/Berlin';

  await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  await ctx.passTo('2027-03-27T08:00Z');
  await ctx.passTo('2027-03-28T07:00Z');
  await ctx.passTo('2027-03-29T07:00Z');

  const came = await ctx.readCame();

  expect(came).toStrictEqual([
    `time.came {"dueAtMs":${String(Date.parse('2027-03-27T08:00Z'))},"isLate":false,"missed":0}`,
    `time.came {"dueAtMs":${String(Date.parse('2027-03-28T07:00Z'))},"isLate":false,"missed":0}`,
    `time.came {"dueAtMs":${String(Date.parse('2027-03-29T07:00Z'))},"isLate":false,"missed":0}`,
  ]);
});

test("#time.repeats follows the user's zone when it changes", async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  ctx.place.zone = 'Europe/Berlin';

  await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  await ctx.passTo('2027-06-01T07:00Z');

  ctx.place.zone = 'America/New_York';

  await ctx.passTo('2027-06-02T07:00Z');
  await ctx.passTo('2027-06-02T13:00Z');

  const came = await ctx.readCame();

  expect(came).toStrictEqual([
    `time.came {"dueAtMs":${String(Date.parse('2027-06-01T07:00Z'))},"isLate":false,"missed":0}`,
    `time.came {"dueAtMs":${String(Date.parse('2027-06-02T13:00Z'))},"isLate":false,"missed":0}`,
  ]);
});

test('#time.repeats comes once for the times missed while nixie was off, and says so', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  ctx.waitTo('2027-06-03T11:00Z');

  await ctx.restart();
  await ctx.passTo('2027-06-03T11:00Z');
  await ctx.passTo('2027-06-03T12:00Z');

  const came = await ctx.readCame();

  expect(came).toStrictEqual([
    `time.came {"dueAtMs":${String(Date.parse('2027-06-03T09:00Z'))},"isLate":true,"missed":2}`,
  ]);
});

test('#time.repeats passes over a time missed by most of a day, and comes the next day', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  ctx.waitTo('2027-06-01T22:00Z');

  await ctx.restart();
  await ctx.passTo('2027-06-01T22:00Z');
  await ctx.passTo('2027-06-02T09:00Z');

  const came = await ctx.readCame();

  expect(came).toStrictEqual([
    `time.came {"dueAtMs":${String(Date.parse('2027-06-02T09:00Z'))},"isLate":false,"missed":0}`,
  ]);
});

test('it marks only the wait whose one time came while the table left the trigger out', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const missedID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });
  const laterID = await ctx.create('time.at', { at: Date.parse('2027-06-01T15:00Z') });

  const names = ctx.row.names;

  ctx.row.names = [];

  await ctx.passTo('2027-06-01T09:00Z');

  ctx.row.names = names;

  const missed = await ctx.readWait(missedID);
  const later = await ctx.readWait(laterID);

  await ctx.passTo('2027-06-01T15:00Z');

  const came = await ctx.readCame();

  expect({ missed: missed?.broken, later: later?.broken, came }).toStrictEqual({
    missed: 'missed',
    later: null,
    came: [
      expect.stringContaining('"reason":"missed"'),
      'time.came {"dueAtMs":1811862000000,"isLate":false,"missed":0}',
    ],
  });
});

test.each([
  ['time.at', { at: Date.parse('2027-06-01T09:00Z') }],
  ['time.repeats', { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } }],
] as const)('it leaves no timer for a stopped wait for %s', async (on, match) => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const waitID = await ctx.create(on, match);

  const subject = { type: 'time.timer', id: waitID };

  const forgotten = await ctx.act('kernel.forget', { subject });

  expect(forgotten).toMatchObject({
    kind: 'refused',
    refusal: { code: 'never-forgotten', subject, endedBy: 'time' },
  });

  await ctx.restart();
  await ctx.act('threads.stop-wait', { triggerID: waitID });

  const pending = await ctx.countPending();

  await ctx.passTo('2027-06-01T09:00Z');

  const came = await ctx.readCame();

  expect({ pending, came }).toStrictEqual({ pending: 0, came: [] });
});

test('it leaves no timer for a wait that was forgotten', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const waitID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  await ctx.act('kernel.forget', { subject: { type: 'threads.wait', id: waitID } });
  await ctx.runWaits();

  const pending = await ctx.countPending();

  expect(pending).toBe(0);
});

test('it fires once when nixie is cut off between the timer and the commit of its firing', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  const crashed = Promise.withResolvers<void>();

  // The timer came due, and nothing of its firing has committed.
  ctx.script.onFiring = () => {
    delete ctx.script.onFiring;
    crashed.resolve(ctx.crash());
  };

  ctx.waitTo('2027-06-01T09:00Z');
  void ctx.runTimers();

  await crashed.promise;

  const atCut = await ctx.readCame();

  await ctx.passTo('2027-06-01T09:01Z');
  await ctx.passTo('2027-06-01T09:30Z');

  const came = await ctx.readCame();

  expect({ atCut, came }).toStrictEqual({
    atCut: [],
    came: ['time.came {"dueAtMs":1811840400000,"isLate":false,"missed":0}'],
  });
});

test('#time.repeats fires once a day when nixie is cut off before the commit of a firing', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const crashed = Promise.withResolvers<void>();

  ctx.script.onFiring = () => {
    delete ctx.script.onFiring;
    crashed.resolve(ctx.crash());
  };

  ctx.waitTo('2027-06-01T09:00Z');
  void ctx.runTimers();

  await crashed.promise;

  const atCut = await ctx.readCame();

  await ctx.passTo('2027-06-01T09:01Z');
  await ctx.passTo('2027-06-01T09:30Z');

  const sameDay = await ctx.readCame();

  await ctx.passTo('2027-06-02T09:00Z');

  const nextDay = await ctx.readCame();

  expect({ atCut, sameDay, nextDay }).toStrictEqual({
    atCut: [],
    sameDay: ['time.came {"dueAtMs":1811840400000,"isLate":false,"missed":0}'],
    nextDay: [
      'time.came {"dueAtMs":1811840400000,"isLate":false,"missed":0}',
      'time.came {"dueAtMs":1811926800000,"isLate":false,"missed":0}',
    ],
  });
});

test('it fires once when nixie is cut off after the commit of a firing and before the thread heard it', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  ctx.waitTo('2027-06-01T09:00Z');

  await ctx.runTimers();
  await ctx.restart();
  await ctx.passTo('2027-06-01T09:30Z');

  const came = await ctx.readCame();

  expect(came).toStrictEqual(['time.came {"dueAtMs":1811840400000,"isLate":false,"missed":0}']);
});

test.each([
  [
    'a time in the past',
    'time.at',
    { at: Date.parse('2027-05-31T09:00Z') },
    'That time has already passed. Pick a time in the future. It is 2027-06-01T02:00:00+02:00 now.',
  ],
  [
    'a time that is now',
    'time.at',
    { at: Date.parse('2027-06-01T00:00Z') },
    'That time has already passed. Pick a time in the future. It is 2027-06-01T02:00:00+02:00 now.',
  ],
  [
    'a schedule that never comes',
    'time.repeats',
    {
      schedule: { repeat: { frequency: 'yearly', byMonth: [2], byMonthDay: [30], at: ['09:00'] } },
    },
    'No time of this repeat comes in the next 400 days. Check that its days, months and hours leave a time that exists, such as a byMonthDay that its byMonth reaches, and a time in at that lies inside hours.',
  ],
] as const)(
  'it refuses to wait for %s, with what to change, and keeps nothing',
  async (_name, on, match, message) => {
    const ctx = await setupTest('2027-06-01T00:00Z');

    ctx.place.zone = 'Europe/Berlin';

    const refused = await ctx.setWait({ on, match: z.json().parse(match) });
    const waits = await ctx.listWaits();
    const pending = await ctx.countPending();

    expect({ refused, waits, pending }).toStrictEqual({
      refused: { kind: 'invalid', issues: [{ path: ['when', 'match'], message }] },
      waits: [],
      pending: 0,
    });
  },
);

test('it takes a repeat that comes each minute, with no minimum gap', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const set = await ctx.setWait({
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'minutely' } } },
  });

  const waits = await ctx.listWaits();

  expect({ kind: set.kind, waits: waits.length }).toStrictEqual({ kind: 'done', waits: 1 });
});

test('it refuses a schedule it cannot read, in the words of the timers', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const refused = await ctx.setWait({
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'fortnightly' } } },
  });

  expect(refused).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['when', 'match'],
        message:
          "time.repeats can't match that: schedule.repeat.frequency set it to minutely, hourly, daily, weekly, monthly or yearly.",
      },
    ],
  });
});

test('#time.skip drops the next time alone, and returns it with the next 3', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const waitID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const skipped = await ctx.act('time.skip', { triggerID: waitID });

  await ctx.restart();
  await ctx.passTo('2027-06-01T09:00Z');
  await ctx.passTo('2027-06-02T09:00Z');

  const came = await ctx.readCame();
  const wait = await ctx.readWait(waitID);

  expect({ skipped, came, match: wait?.match }).toStrictEqual({
    skipped: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: {
        skippedAtMs: Date.parse('2027-06-01T09:00Z'),
        nextAtMs: [
          Date.parse('2027-06-02T09:00Z'),
          Date.parse('2027-06-03T09:00Z'),
          Date.parse('2027-06-04T09:00Z'),
        ],
      },
      changed: '',
    },
    came: [
      `time.came {"dueAtMs":${String(Date.parse('2027-06-02T09:00Z'))},"isLate":false,"missed":0}`,
    ],
    match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  });
});

test('it keeps a skip and the open card when a wait that broke is asked for again', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const match = { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } };

  const waitID = await ctx.create('time.repeats', match);

  await ctx.act('time.skip', { triggerID: waitID });
  await ctx.hold('time.skip', { triggerID: waitID });

  const before = await ctx.readTimers();

  await ctx.restart({ hasTime: false });
  await ctx.runWaits();

  ctx.waitTo('2027-06-01T01:00Z');

  await ctx.runWaits();

  const gone = await ctx.readWait(waitID);

  await ctx.restart({ hasTime: true });

  const againID = await ctx.create('time.repeats', match);
  const back = await ctx.readWait(waitID);

  expect({
    gone: gone?.broken,
    isSame: againID === waitID,
    back: back?.broken,
    timers: await ctx.readTimers(),
    cards: await ctx.countOpenCards(),
  }).toStrictEqual({
    gone: 'source-gone',
    isSame: true,
    back: null,
    timers: before,
    cards: 1,
  });
});

test('it closes the open card when a broken wait asked for again starts on another day', async () => {
  const ctx = await setupTest('2027-06-01T20:00Z');

  // It is 2 June in Tokyo, where the schedule starts, and still 1 June in Los Angeles.
  ctx.place.zone = 'Asia/Tokyo';

  const match = { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } };

  const waitID = await ctx.create('time.repeats', match);
  const held = await ctx.hold('time.skip', { triggerID: waitID });

  await ctx.restart({ hasTime: false });
  await ctx.runWaits();

  ctx.waitTo('2027-06-01T21:00Z');

  await ctx.runWaits();
  await ctx.restart({ hasTime: true });

  ctx.place.zone = 'America/Los_Angeles';

  const againID = await ctx.create('time.repeats', match);
  const cards = await ctx.countOpenCards();

  expect({ held: held.kind, isSame: againID === waitID, cards }).toStrictEqual({
    held: 'asked',
    isSame: true,
    cards: 0,
  });
});

test('#time.skip closes its card once the time it would drop has come', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const waitID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const held = await ctx.hold('time.skip', { triggerID: waitID });
  const before = await ctx.countOpenCards();

  await ctx.passTo('2027-06-01T09:00Z');

  const after = await ctx.countOpenCards();

  expect({ held: held.kind, before, after }).toStrictEqual({ held: 'asked', before: 1, after: 0 });
});

test.each([
  ['time.skip', {}],
  ['time.postpone', { until: Date.parse('2027-06-01T12:00Z') }],
])('it closes the card to move a next time once %s moved that time', async (operation, input) => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const waitID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const untilMs = Date.parse('2027-06-01T15:00Z');

  const held = await ctx.hold('time.postpone', { triggerID: waitID, until: untilMs });

  await ctx.act(operation, { triggerID: waitID, ...input });

  const cards = await ctx.countOpenCards();

  expect({ held: held.kind, cards }).toStrictEqual({ held: 'asked', cards: 0 });
});

test('#time.postpone moves the next time alone, and returns the next 3', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const waitID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const postponed = await ctx.act('time.postpone', {
    triggerID: waitID,
    until: Date.parse('2027-06-01T15:00Z'),
  });

  await ctx.passTo('2027-06-01T09:00Z');
  await ctx.passTo('2027-06-01T15:00Z');
  await ctx.passTo('2027-06-02T09:00Z');

  const came = await ctx.readCame();

  expect({ postponed, came }).toStrictEqual({
    postponed: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: {
        nextAtMs: [
          Date.parse('2027-06-01T15:00Z'),
          Date.parse('2027-06-02T09:00Z'),
          Date.parse('2027-06-03T09:00Z'),
        ],
      },
      changed: '',
    },
    came: [
      `time.came {"dueAtMs":${String(Date.parse('2027-06-01T15:00Z'))},"isLate":false,"missed":0}`,
      `time.came {"dueAtMs":${String(Date.parse('2027-06-02T09:00Z'))},"isLate":false,"missed":0}`,
    ],
  });
});

test.each([
  ['2027-05-31T09:00Z', 'past', 'That time has already passed. Pick a time in the future.'],
  [
    '2027-06-01T07:00Z',
    'not-later',
    'The next time is 2027-06-01T09:00:00+02:00, and postponing holds it until a later time. Pick a time after it.',
  ],
  [
    '2027-06-02T07:00Z',
    'too-far',
    'The time after the next is 2027-06-02T09:00:00+02:00, and the next one must come before it. Pick an earlier time, or use triggers_skip to drop the next time.',
  ],
])(
  '#time.postpone refuses to move the next time to %s, as %s, and leaves it',
  async (until, kind, sentence) => {
    const ctx = await setupTest('2027-06-01T00:00Z');

    ctx.place.zone = 'Europe/Berlin';

    const waitID = await ctx.create('time.repeats', {
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
    });

    const refused = await ctx.act('time.postpone', {
      triggerID: waitID,
      until: Date.parse(until),
    });

    await ctx.passTo('2027-06-01T07:00Z');

    const came = await ctx.readCame();

    expect({ refused, came }).toStrictEqual({
      refused: {
        kind: 'refused',
        actionID: expect.any(String),
        refusal: { kind, sentence },
        sentence,
      },
      came: [
        `time.came {"dueAtMs":${String(Date.parse('2027-06-01T07:00Z'))},"isLate":false,"missed":0}`,
      ],
    });
  },
);

test.each([
  ['time.skip', {}],
  ['time.postpone', { until: Date.parse('2027-06-01T15:00Z') }],
])('it refuses %s on a wait for one time, and says what to do instead', async (operation, more) => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const waitID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });
  const refused = await ctx.act(operation, { triggerID: waitID, ...more });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'not-repeating',
      sentence:
        'That trigger is for one time. To move it, set a new trigger and stop this one. To drop it, stop it.',
    },
  });
});

test.each([
  ['time.skip', {}],
  ['time.postpone', { until: Date.parse('2027-06-01T15:00Z') }],
])('it refuses %s to whoever may not stop the wait, and moves nothing', async (operation, more) => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const waitID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const refused = await ctx.actAsAssistant(operation, { triggerID: waitID, ...more });

  await ctx.passTo('2027-06-01T09:00Z');

  const came = await ctx.readCame();

  expect({ refused, came }).toStrictEqual({
    refused: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        kind: 'unknown-wait',
        sentence: 'No trigger for a time that you may change has that ID.',
      },
      sentence: 'No trigger for a time that you may change has that ID.',
    },
    came: [
      `time.came {"dueAtMs":${String(Date.parse('2027-06-01T09:00Z'))},"isLate":false,"missed":0}`,
    ],
  });
});

test.each([
  ['time.skip', {}],
  ['time.postpone', { until: Date.parse('2027-06-01T15:00Z') }],
])('it refuses %s on a wait that has stopped', async (operation, more) => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const waitID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  await ctx.act('threads.stop-wait', { triggerID: waitID });

  const refused = await ctx.act(operation, { triggerID: waitID, ...more });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-wait' } });
});

test.each<['message' | 'settings']>([['message'], ['settings']])(
  '#time.now answers with the time in UTC and where the user is now, by a zone from their %s',
  async (source) => {
    const ctx = await setupTest('2026-06-11T10:01:30Z');

    ctx.place.zone = 'Europe/London';
    ctx.place.source = source;

    const now = await ctx.act('time.now', {});

    expect(now).toStrictEqual({
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: {
        utc: '2026-06-11T10:01:30.000Z',
        local: '2026-06-11T11:01:30+01:00',
        weekday: 'Thursday',
        timeZone: 'Europe/London',
        timeZoneFrom: source,
        nowMs: Date.UTC(2026, 5, 11, 10, 1, 30),
      },
    });
  },
);

test('#time.now refuses an input with a field, since it takes none', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const result = await ctx.act('time.now', { zone: 'UTC' });

  expect(result).toMatchObject({ kind: 'invalid' });
});

test('#time.now is offered with its description and a closed empty input', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const listing = ctx.findListing('time.now');

  expect(listing).toMatchObject({
    toolName: 'time_now',
    description:
      "Returns the current time in UTC and in local time, with the weekday and the time zone. Use it whenever an answer depends on the date or the time, such as today, tomorrow or how long until a time. The zone is the one from {{ owner.name }}'s newest message, so it follows them when they travel. When timeZoneFrom is settings, no message carried a zone, so {{ owner.name }} may be elsewhere.",
    input: { type: 'object', additionalProperties: false, properties: {} },
  });
});

test.each([
  { on: 'time.at', match: { at: Date.parse('2027-06-01T09:00Z') } },
  {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
  },
] as const)('it fires $on once for a time missed while the clock advances', async (row) => {
  const ctx = await setupTest('2027-06-01T08:00Z');

  await ctx.create(row.on, row.match);
  await ctx.passTo('2027-06-01T10:01Z');
  await ctx.passTo('2027-06-01T10:30Z');

  const came = await ctx.readCame();

  expect(came).toHaveLength(1);
});

test.each([
  {
    when: { on: 'time.at', match: { at: Date.parse('2027-06-02T09:00Z') } },
    words: 'once on Wed 2 Jun 2027 at 09:00 (UTC)',
  },
  {
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'weekly', byDay: ['mon'], at: ['09:00'] } } },
    },
    words: 'every Monday at 09:00 (UTC)',
  },
  {
    when: {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: { frequency: 'hourly', byDay: ['fri'], byMonthDay: [1], starts: '2027-01-01' },
          hours: { from: '08:00', until: '17:00' },
          zone: 'Europe/Lisbon',
          catchUp: 'skip',
        },
      },
    },
    words:
      'every hour, on day 1 but only on Friday between 08:00 and 17:00 from Fri 1 Jan 2027 (always Europe/Lisbon), skipping missed times',
  },
])('it says what a wait for $when.on asks for as "$words"', async (row) => {
  const ctx = await setupTest('2027-06-01T10:00Z');
  const words = await ctx.readAskedWords(row.when);

  expect(words).toStrictEqual([row.words]);
});

test('it tells the thread when a time that came late was due', async () => {
  const ctx = await setupTest('2027-06-01T10:00Z');

  await ctx.create('time.at', { at: Date.parse('2027-06-01T11:00Z') });

  ctx.waitTo('2027-06-01T13:00Z');

  await ctx.passTo('2027-06-01T13:01Z');

  const dueTimes = await ctx.readDueTimes();

  expect(dueTimes).toStrictEqual([Date.parse('2027-06-01T11:00Z')]);
});
