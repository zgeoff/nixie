import { expect, test } from 'bun:test';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import type { When } from '@heynixie/threads';
import { buildChores } from '@heynixie/threads/test-utils';
import type { ChoresOptions } from '@heynixie/threads/test-utils';
import type { FeatureTimers, Schedule } from '@heynixie/timers';
import { buildTimerBench } from '@heynixie/timers/test-utils';
import { z } from 'zod';
import { createTime } from './create-time.ts';
import { readTimerRow } from './state/read-timer-row.ts';

async function setupTest(startAt: string) {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  const place: { zone: string; source: 'message' | 'settings' } = {
    zone: 'UTC',
    source: 'message',
  };

  const row = { names: ['chores.create', 'time.at', 'time.repeats'] };
  const readZone = () => Promise.resolve(place.zone);

  const script: {
    workOn: ChoresOptions['workOn'];
    onPicked?: NonNullable<ChoresOptions['onPicked']>;
  } = { workOn: () => 'over' };

  // Each start builds fresh features and services, as a restarted process would.
  const createAll = () => {
    const chores = buildChores({
      workOn: (heard) => script.workOn(heard),
      onPicked: (tx, fired) => script.onPicked?.(tx, fired) ?? Promise.resolve(),
    });

    const service = threads.create({
      actorID: assistant.id,
      userID: user.id,
      operationsFor: (kind) => (kind === 'chores' ? row.names : []),
      isKindNamed: () => true,
      wakeLimit: { times: 4, tells: 'home' },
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
      features: [chores.feature, time.feature],
      services: [service, bench.service],
    };
  };

  const current = { parts: createAll() };

  // The one operation the user is asked about first, or null for none.
  const held: { operation: string | null } = { operation: null };

  const first = await startTestHost({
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

  const readWait = (choreID: string) =>
    running.host.read(current.parts.chores.feature, (tx) =>
      current.parts.chores.waits.read(tx.wired, choreID),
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
    create: async (on: 'time.at' | 'time.repeats', match: object): Promise<string> => {
      const made = await act('chores.create', { brief: 'Water.', when: { on, match } });

      if (made.kind !== 'done') {
        throw new Error(`no chore was made: ${JSON.stringify(made)}`);
      }

      return z.object({ choreID: z.string() }).parse(made.value).choreID;
    },
    hold: async (operation: string, input: unknown) => {
      held.operation = operation;

      const result = await act(operation, input);

      held.operation = null;

      return result;
    },
    countOpenCards: async () => {
      const open = await act('kernel.questions', { state: 'open' });

      return z.object({ value: z.array(z.unknown()) }).parse(open).value.length;
    },
    readWait,
    readTimers: () => current.parts.bench.readTimers(),
    writeLegacyRepeat: (choreID: string, waitID: string, schedule: Schedule, text: string) =>
      running.host.write(current.parts.time.feature, async (tx) => {
        const due = current.parts.time.feature.uses.find((use) => use.service === 'timers');

        const timers = z
          .custom<Pick<FeatureTimers, 'repeat' | 'cancel'>>(
            (use) =>
              typeof use === 'object' &&
              use !== null &&
              'repeat' in use &&
              typeof use.repeat === 'function' &&
              'cancel' in use &&
              typeof use.cancel === 'function',
          )
          .parse(due);

        const timer = await readTimerRow(tx, waitID);

        if (timer === undefined) {
          throw new Error('the wait has no timer');
        }

        const key = `${waitID}/${tx.fingerprint(text)}`;

        await timers.cancel(tx.wired, timer.timer_key);

        await tx.append({
          kind: 'time.armed',
          subject: { type: 'time.timer', id: waitID },
          clear: { name: 'repeats', timerKey: key },
        });

        await timers.repeat(tx.wired, {
          key,
          schedule,
          payload: { waitID, name: 'repeats' },
          subjects: [{ type: 'chores.chore', id: choreID }],
        });

        return key;
      }),
    readWaitID: async (choreID: string): Promise<string> => {
      const wait = await readWait(choreID);

      return wait?.waitID ?? 'no wait';
    },
    readChores: () =>
      running.host.read(current.parts.chores.feature, (tx) => current.parts.chores.readChores(tx)),

    // What each run heard after its brief.
    readCame: async () => {
      const heard = await running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.chores.readHeard(tx),
      );

      return heard.flatMap((words) => words.slice(1));
    },
    describeWhen: (when: When) =>
      running.host.read(current.parts.chores.feature, (tx) =>
        current.parts.chores.waits.describe(tx.wired, when),
      ),
    countPending: async () => {
      const lines = await current.parts.bench.readTimers();

      return lines.filter((line) => line.state === 'pending').length;
    },
    runTimers: () => current.parts.bench.run(),
    runChores: () => running.host.runWorker('threads.chores-1'),
    readPassed: (waitID: string) =>
      running.host.read(current.parts.time.feature, (tx) =>
        current.parts.time.readPassed(tx.wired, { waitID, sinceMs: 0 }),
      ),

    // Moves the clock to a moment, then the timers look, then the chores step until they rest.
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
    restart: async () => {
      current.parts = createAll();

      running.host = await running.host.restart(current.parts.features, current.parts.services);
    },
  };
}

test('#time.at fires once at its time, ends the chore that waited, and leaves no wait and no timer', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const choreID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  await ctx.passTo('2027-06-01T08:59Z');

  const before = await ctx.readCame();

  await ctx.passTo('2027-06-01T09:00Z');
  await ctx.passTo('2027-06-02T09:00Z');

  const came = await ctx.readCame();
  const chores = await ctx.readChores();
  const wait = await ctx.readWait(choreID);
  const pending = await ctx.countPending();

  expect({ before, came, chores, wait, pending }).toStrictEqual({
    before: [],
    came: ['time.came {"dueAtMs":1811840400000,"isLate":false,"missed":0}'],
    chores: [{ choreID, state: 'ended', runs: 1, running: 0 }],
    wait: null,
    pending: 0,
  });
});

test('#time.at fires once after a restart before its time', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const choreID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  await ctx.restart();
  await ctx.passTo('2027-06-01T09:00Z');
  await ctx.restart();
  await ctx.passTo('2027-06-01T09:05Z');

  const came = await ctx.readCame();
  const wait = await ctx.readWait(choreID);

  expect({ came, wait }).toStrictEqual({
    came: ['time.came {"dueAtMs":1811840400000,"isLate":false,"missed":0}'],
    wait: null,
  });
});

test('#time.at fires once after a restart past its time, and says it came late', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const choreID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  ctx.waitTo('2027-06-04T12:00Z');

  await ctx.restart();
  await ctx.passTo('2027-06-04T12:00Z');
  await ctx.passTo('2027-06-04T12:05Z');

  const came = await ctx.readCame();
  const wait = await ctx.readWait(choreID);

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

test('#time.repeats waits for a run that still works, then starts one within half the interval', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.create('time.repeats', { schedule: { repeat: { frequency: 'hourly' } } });

  ctx.waitTo('2027-06-01T01:00Z');

  await ctx.runTimers();

  ctx.waitTo('2027-06-01T02:00Z');

  await ctx.runTimers();

  const during = await ctx.readChores();

  // The first run ends.
  await ctx.runChores();
  await ctx.passTo('2027-06-01T02:20Z');

  const after = await ctx.readChores();

  expect({
    during: during.map((chore) => chore.runs),
    after: after.map((chore) => chore.runs),
    came: await ctx.readCame(),
  }).toStrictEqual({
    during: [1],
    after: [2],
    came: [
      `time.came {"dueAtMs":${String(Date.parse('2027-06-01T01:00Z'))},"isLate":false,"missed":0}`,
      `time.came {"dueAtMs":${String(Date.parse('2027-06-01T02:00Z'))},"isLate":true,"missed":0}`,
    ],
  });
});

test('#time.repeats passes over a time once a run worked past half the interval, and keeps why', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'hourly' } },
  });

  ctx.waitTo('2027-06-01T01:00Z');

  await ctx.runTimers();

  ctx.waitTo('2027-06-01T02:00Z');

  await ctx.runTimers();

  ctx.waitTo('2027-06-01T02:31Z');

  await ctx.runTimers();
  await ctx.runChores();
  await ctx.passTo('2027-06-01T02:32Z');

  const chores = await ctx.readChores();
  const waitID = await ctx.readWaitID(choreID);

  expect({
    runs: chores.map((chore) => chore.runs),
    passed: await ctx.readPassed(waitID),
  }).toStrictEqual({
    runs: [1],
    passed: [
      {
        dueAtMs: Date.parse('2027-06-01T02:00Z'),
        cameAtMs: null,
        missed: 0,
        reason: 'too-late',
      },
    ],
  });
});

test('#readPassed gives the late times of the one wait it is asked for', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const choreID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['08:00'] } },
  });

  const waitID = await ctx.readWaitID(choreID);

  await ctx.passTo('2027-06-01T10:00Z');

  const passed = await ctx.readPassed(waitID);

  expect(passed).toStrictEqual([
    {
      dueAtMs: Date.parse('2027-06-01T09:00Z'),
      cameAtMs: Date.parse('2027-06-01T10:00Z'),
      missed: 0,
      reason: null,
    },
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

test('it fires a wait moved to another time at the new time alone', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const choreID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  await ctx.act('chores.change', {
    choreID,
    when: { on: 'time.at', match: { at: Date.parse('2027-06-01T15:00Z') } },
  });

  const pending = await ctx.countPending();

  await ctx.passTo('2027-06-01T09:00Z');

  const atOldTime = await ctx.readCame();

  await ctx.passTo('2027-06-01T15:00Z');

  const came = await ctx.readCame();

  expect({ pending, atOldTime, came }).toStrictEqual({
    pending: 1,
    atOldTime: [],
    came: [
      `time.came {"dueAtMs":${String(Date.parse('2027-06-01T15:00Z'))},"isLate":false,"missed":0}`,
    ],
  });
});

test('it fires a wait moved to another time after it had fired, at the new time alone', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  await ctx.passTo('2027-06-01T09:00Z');

  await ctx.act('chores.change', {
    choreID,
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['15:00'] } } },
    },
  });

  await ctx.passTo('2027-06-01T15:00Z');
  await ctx.passTo('2027-06-02T09:00Z');

  const came = await ctx.readCame();
  const pending = await ctx.countPending();

  expect({ came, pending }).toStrictEqual({
    came: [
      `time.came {"dueAtMs":${String(Date.parse('2027-06-01T09:00Z'))},"isLate":false,"missed":0}`,
      `time.came {"dueAtMs":${String(Date.parse('2027-06-01T15:00Z'))},"isLate":false,"missed":0}`,
    ],
    pending: 1,
  });
});

test('it fires a schedule moved to a zone where the time that fired today is still to come', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'Europe/Berlin' },
  });

  await ctx.passTo('2027-06-01T07:00Z');

  await ctx.act('chores.change', {
    choreID,
    when: {
      on: 'time.repeats',
      match: {
        schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'America/New_York' },
      },
    },
  });

  await ctx.passTo('2027-06-01T13:00Z');

  const came = await ctx.readCame();

  expect(came).toStrictEqual([
    `time.came {"dueAtMs":${String(Date.parse('2027-06-01T07:00Z'))},"isLate":false,"missed":0}`,
    `time.came {"dueAtMs":${String(Date.parse('2027-06-01T13:00Z'))},"isLate":false,"missed":0}`,
  ]);
});

test('it fires a wait at the later time it is set to after it missed its one time', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const choreID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  const names = ctx.row.names;

  ctx.row.names = ['chores.create'];

  await ctx.passTo('2027-06-01T09:00Z');

  ctx.row.names = names;

  await ctx.act('chores.change', {
    choreID,
    when: { on: 'time.at', match: { at: Date.parse('2027-06-01T15:00Z') } },
  });

  await ctx.passTo('2027-06-01T15:00Z');

  const came = await ctx.readCame();

  expect(came).toStrictEqual(['time.came {"dueAtMs":1811862000000,"isLate":false,"missed":0}']);
});

test('it marks only the wait whose one time came while the table left the trigger out', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const missedID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });
  const laterID = await ctx.create('time.at', { at: Date.parse('2027-06-01T15:00Z') });

  const names = ctx.row.names;

  ctx.row.names = ['chores.create'];

  await ctx.passTo('2027-06-01T09:00Z');

  ctx.row.names = names;

  const missed = await ctx.readWait(missedID);
  const later = await ctx.readWait(laterID);

  await ctx.passTo('2027-06-01T15:00Z');

  const came = await ctx.readCame();

  expect({ missed: missed?.broken, later: later?.broken, came }).toStrictEqual({
    missed: 'missed',
    later: null,
    came: ['time.came {"dueAtMs":1811862000000,"isLate":false,"missed":0}'],
  });
});

test('it fires a wait changed from a schedule to one time at that time alone', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  await ctx.act('chores.change', {
    choreID,
    when: { on: 'time.at', match: { at: Date.parse('2027-06-01T15:00Z') } },
  });

  await ctx.passTo('2027-06-01T09:00Z');
  await ctx.passTo('2027-06-01T15:00Z');

  const came = await ctx.readCame();
  const pending = await ctx.countPending();

  expect({ came, pending }).toStrictEqual({
    came: [
      `time.came {"dueAtMs":${String(Date.parse('2027-06-01T15:00Z'))},"isLate":false,"missed":0}`,
    ],
    pending: 0,
  });
});

test.each([
  ['time.at', { at: Date.parse('2027-06-01T09:00Z') }],
  ['time.repeats', { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } }],
] as const)('it leaves no timer for a stopped wait for %s', async (on, match) => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const choreID = await ctx.create(on, match);
  const waitID = await ctx.readWaitID(choreID);

  const subject = { type: 'time.timer', id: waitID };

  const forgotten = await ctx.act('kernel.forget', { subject });

  expect(forgotten).toMatchObject({
    kind: 'refused',
    refusal: { code: 'never-forgotten', subject, endedBy: 'time' },
  });

  await ctx.restart();
  await ctx.act('chores.stop', { choreID });

  const pending = await ctx.countPending();

  await ctx.passTo('2027-06-01T09:00Z');

  const came = await ctx.readCame();

  expect({ pending, came }).toStrictEqual({ pending: 0, came: [] });
});

test('it leaves no timer for a stopped wait whose match was forgotten', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  await ctx.act('chores.forget', { choreID });
  await ctx.act('chores.stop', { choreID });

  const pending = await ctx.countPending();

  expect(pending).toBe(0);
});

test('it fires once when nixie is cut off between the timer and the commit of its firing', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const choreID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  const crashed = Promise.withResolvers<undefined>();

  // The timer came due and the chore picked its thread, and none of it has committed.
  ctx.script.onPicked = async () => {
    delete ctx.script.onPicked;

    await ctx.crash();

    crashed.resolve(undefined);
  };

  ctx.waitTo('2027-06-01T09:00Z');
  void ctx.runTimers();

  await crashed.promise;

  const atCut = await ctx.readChores();

  await ctx.passTo('2027-06-01T09:01Z');
  await ctx.passTo('2027-06-01T09:30Z');

  const chores = await ctx.readChores();
  const came = await ctx.readCame();

  expect({ atCut, chores, came }).toStrictEqual({
    atCut: [{ choreID, state: 'open', runs: 0, running: 0 }],
    chores: [{ choreID, state: 'ended', runs: 1, running: 0 }],
    came: ['time.came {"dueAtMs":1811840400000,"isLate":false,"missed":0}'],
  });
});

test('#time.repeats fires once a day when nixie is cut off before the commit of a firing', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const crashed = Promise.withResolvers<undefined>();

  ctx.script.onPicked = async () => {
    delete ctx.script.onPicked;

    await ctx.crash();

    crashed.resolve(undefined);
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

test('it fires once when nixie is cut off after the commit of a firing and before its run', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');
  const choreID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });

  ctx.waitTo('2027-06-01T09:00Z');

  await ctx.runTimers();
  await ctx.restart();
  await ctx.passTo('2027-06-01T09:30Z');

  const chores = await ctx.readChores();

  expect(chores).toStrictEqual([{ choreID, state: 'ended', runs: 1, running: 0 }]);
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
    'a schedule with less than 5 minutes between two times',
    'time.repeats',
    { schedule: { repeat: { frequency: 'daily', at: ['09:00', '09:04'] } } },
    'Times must come at least 5 minutes apart, and 2 of these are closer. Widen the interval, or drop a time from at.',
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
  'it refuses to check %s, with what to change, and keeps nothing',
  async (_name, on, match, message) => {
    const ctx = await setupTest('2027-06-01T00:00Z');

    ctx.place.zone = 'Europe/Berlin';

    const refused = await ctx.act('chores.create', { brief: 'Water.', when: { on, match } });
    const chores = await ctx.readChores();
    const pending = await ctx.countPending();

    expect({ refused, chores, pending }).toStrictEqual({
      refused: { kind: 'invalid', issues: [{ path: ['when', 'match'], message }] },
      chores: [],
      pending: 0,
    });
  },
);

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
    'a schedule with less than 5 minutes between two times',
    'time.repeats',
    { schedule: { repeat: { frequency: 'daily', at: ['09:00', '09:04'] } } },
    'Times must come at least 5 minutes apart, and 2 of these are closer. Widen the interval, or drop a time from at.',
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
  'it refuses to set %s, with what to change, and keeps the wait as it was',
  async (_name, on, match, reason) => {
    const ctx = await setupTest('2027-06-01T00:00Z');

    ctx.place.zone = 'Europe/Berlin';

    const choreID = await ctx.create('time.repeats', {
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
    });

    const before = await ctx.readWait(choreID);
    const refused = await ctx.act('chores.change', { choreID, when: { on, match } });
    const after = await ctx.readWait(choreID);
    const pending = await ctx.countPending();

    expect({ refused, after, pending }).toStrictEqual({
      refused: { kind: 'refused', actionID: expect.any(String), refusal: { reason } },
      after: before,
      pending: 1,
    });
  },
);

test('it refuses a schedule it cannot read, in the words of the timers', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const refused = await ctx.act('chores.create', {
    brief: 'Water.',
    when: { on: 'time.repeats', match: { schedule: { repeat: { frequency: 'fortnightly' } } } },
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

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const waitID = await ctx.readWaitID(choreID);
  const skipped = await ctx.act('time.skip', { triggerID: waitID });

  await ctx.restart();
  await ctx.passTo('2027-06-01T09:00Z');
  await ctx.passTo('2027-06-02T09:00Z');

  const came = await ctx.readCame();
  const wait = await ctx.readWait(choreID);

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

test('it fires the same local hour in a newly chosen zone after the old one fired', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const repeat = { frequency: 'weekly', byDay: ['tue', 'wed'], at: ['09:00'] };

  const choreID = await ctx.create('time.repeats', { schedule: { repeat, zone: 'UTC' } });

  await ctx.passTo('2027-06-01T09:00Z');

  await ctx.act('chores.change', {
    choreID,
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat, zone: 'America/New_York' } },
    },
  });

  await ctx.passTo('2027-06-01T13:00Z');

  const came = await ctx.readCame();

  expect(came).toStrictEqual([
    `time.came {"dueAtMs":${String(Date.parse('2027-06-01T09:00Z'))},"isLate":false,"missed":0}`,
    `time.came {"dueAtMs":${String(Date.parse('2027-06-01T13:00Z'))},"isLate":false,"missed":0}`,
  ]);
});

test('it keeps the skipped time and timer key when a restarted wait reorders weekdays', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'weekly', byDay: ['wed', 'tue'], at: ['09:00'] } },
  });

  await ctx.act('time.skip', { triggerID: await ctx.readWaitID(choreID) });

  const before = await ctx.readTimers();

  await ctx.restart();

  const held = await ctx.hold('time.skip', { triggerID: await ctx.readWaitID(choreID) });

  await ctx.act('chores.change', {
    choreID,
    when: {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: { frequency: 'weekly', byDay: [{ day: 'tue' }, 'wed'], at: ['09:00'] },
        },
      },
    },
  });

  const changed = await ctx.act('chores.change', {
    choreID,
    when: {
      on: 'time.repeats',
      match: {
        schedule: { repeat: { frequency: 'weekly', byDay: ['wed', 'tue'], at: ['09:00'] } },
      },
    },
  });

  const wait = await ctx.readWait(choreID);

  expect({
    changed: changed.kind,
    timers: await ctx.readTimers(),
    held: held.kind,
    cards: await ctx.countOpenCards(),
    match: wait?.match,
  }).toStrictEqual({
    changed: 'done',
    timers: before,
    held: 'asked',
    cards: 1,
    match: { schedule: { repeat: { frequency: 'weekly', byDay: ['wed', 'tue'], at: ['09:00'] } } },
  });
});

test.each([
  ['in one edit', []],
  ['across edits', [{ byDay: ['tue', 'wed'] }, { byDay: ['wed', 'tue'], starts: '2027-06-01' }]],
] as const)(
  'it keeps a legacy skip and question when reordering and filling the start %s',
  async (_case, edits) => {
    const ctx = await setupTest('2027-06-01T00:00Z');

    const repeat = { frequency: 'weekly', byDay: ['wed', 'tue'], at: ['09:00'] } as const;
    const schedule = { repeat, zone: 'UTC', catchUp: 'once' } as const;

    const choreID = await ctx.create('time.repeats', { schedule });
    const triggerID = await ctx.readWaitID(choreID);

    const key = await ctx.writeLegacyRepeat(
      choreID,
      triggerID,
      schedule,
      '["weekly",1,[["wed",null],["tue",null]],null,null,["09:00"],"",null,"UTC","once"]',
    );

    await ctx.act('time.skip', { triggerID });
    await ctx.restart();

    const held = await ctx.hold('time.skip', { triggerID });

    const change = (edit: Pick<Schedule['repeat'], 'byDay' | 'starts'>) =>
      ctx.act('chores.change', {
        choreID,
        when: {
          on: 'time.repeats',
          match: { schedule: { ...schedule, repeat: { ...repeat, ...edit } } },
        },
      });

    for (const edit of edits) {
      await change(edit);
    }

    const changed = await change({ byDay: ['tue', 'wed'], starts: '2027-06-01' });

    const dueAtMs = Date.parse('2027-06-02T09:00Z');

    const timers = await ctx.readTimers();
    const cards = await ctx.countOpenCards();

    await ctx.passTo('2027-06-01T09:00Z');
    await ctx.passTo('2027-06-02T09:00Z');

    expect({
      changed: changed.kind,
      timers,
      held: held.kind,
      cards,
      came: await ctx.readCame(),
    }).toStrictEqual({
      changed: 'done',
      came: [`time.came {"dueAtMs":${String(dueAtMs)},"isLate":false,"missed":0}`],
      timers: [
        {
          key: `time/${key}|2027-06-02T09:00`,
          dueAtMs,
          nextTryAtMs: dueAtMs,
          attempts: 0,
          state: 'pending',
        },
      ],
      held: 'asked',
      cards: 1,
    });
  },
);

test.each([
  [{}, { starts: '2027-05-31' }, '2027-06-01'],
  [{}, { starts: '2027-06-03' }, '2027-06-03'],
  [{ starts: '2027-07-01' }, {}, '2027-06-01'],
] as const)(
  'it replaces the timer and closes a pending question when the start changes from %j to %j',
  async (original, replacement, next) => {
    const ctx = await setupTest('2027-06-01T00:00Z');

    const repeat = { frequency: 'daily', at: ['09:00'] };

    const choreID = await ctx.create('time.repeats', {
      schedule: { repeat: { ...repeat, ...original } },
    });

    const held = await ctx.hold('time.skip', { triggerID: await ctx.readWaitID(choreID) });
    const [before] = await ctx.readTimers();

    await ctx.act('chores.change', {
      choreID,
      when: {
        on: 'time.repeats',
        match: { schedule: { repeat: { ...repeat, ...replacement } } },
      },
    });

    const wait = await ctx.readWait(choreID);
    const [after] = await ctx.readTimers();

    expect({
      held: held.kind,
      cards: await ctx.countOpenCards(),
      nextAtMs: wait?.nextAtMs,
      sameKey: after?.key.split('|')[0] === before?.key.split('|')[0],
    }).toStrictEqual({
      held: 'asked',
      cards: 0,
      nextAtMs: Date.parse(`${next}T09:00Z`),
      sameKey: false,
    });
  },
);

test.each([
  ['time.skip', {}, '2027-06-07T02:00Z'],
  ['time.postpone', { until: Date.parse('2027-06-07T01:30Z') }, '2027-06-07T01:30Z'],
] as const)(
  'it keeps %s and the open question when Monday is listed twice',
  async (operation, input, next) => {
    const ctx = await setupTest('2027-06-07T00:00Z');

    const repeat = { frequency: 'hourly', byDay: ['mon'] };

    const choreID = await ctx.create('time.repeats', { schedule: { repeat } });
    const triggerID = await ctx.readWaitID(choreID);

    await ctx.act(operation, { triggerID, ...input });

    const held = await ctx.hold('time.skip', { triggerID });
    const before = await ctx.readTimers();

    const changed = await ctx.act('chores.change', {
      choreID,
      when: {
        on: 'time.repeats',
        match: { schedule: { repeat: { ...repeat, byDay: ['mon', 'mon'] } } },
      },
    });

    const wait = await ctx.readWait(choreID);

    expect({
      changed: changed.kind,
      held: held.kind,
      cards: await ctx.countOpenCards(),
      nextAtMs: wait?.nextAtMs,
      timers: await ctx.readTimers(),
    }).toStrictEqual({
      changed: 'done',
      held: 'asked',
      cards: 1,
      nextAtMs: Date.parse(next),
      timers: before,
    });
  },
);

test('it drops a skip and closes the old card when one weekday changes', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'weekly', byDay: ['wed', 'tue'], at: ['09:00'] } },
  });

  const triggerID = await ctx.readWaitID(choreID);

  await ctx.act('time.skip', { triggerID });

  const held = await ctx.hold('time.skip', { triggerID });

  await ctx.act('chores.change', {
    choreID,
    when: {
      on: 'time.repeats',
      match: {
        schedule: { repeat: { frequency: 'weekly', byDay: ['tue', 'thu'], at: ['09:00'] } },
      },
    },
  });

  const wait = await ctx.readWait(choreID);
  const cards = await ctx.countOpenCards();

  expect({ held: held.kind, cards, nextAtMs: wait?.nextAtMs }).toStrictEqual({
    held: 'asked',
    cards: 0,
    nextAtMs: Date.parse('2027-06-01T09:00Z'),
  });
});

test('it keeps a skip when the same schedule is set again with its defaults written out', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'weekly', byDay: ['tue', 'wed'], at: ['09:00'] } },
  });

  await ctx.act('time.skip', { triggerID: await ctx.readWaitID(choreID) });

  await ctx.act('chores.change', {
    choreID,
    when: {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: {
            frequency: 'weekly',
            interval: 1,
            byDay: [{ day: 'tue' }, { day: 'wed' }],
            at: ['09:00'],
            starts: '2027-06-01',
          },
          zone: 'owner',
          catchUp: 'once',
        },
      },
    },
  });

  await ctx.passTo('2027-06-01T09:00Z');
  await ctx.passTo('2027-06-02T09:00Z');

  const came = await ctx.readCame();

  expect(came).toStrictEqual([
    `time.came {"dueAtMs":${String(Date.parse('2027-06-02T09:00Z'))},"isLate":false,"missed":0}`,
  ]);
});

test('#time.skip closes its card once the time it would drop has come', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const waitID = await ctx.readWaitID(choreID);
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

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const waitID = await ctx.readWaitID(choreID);

  const untilMs = Date.parse('2027-06-01T15:00Z');

  const held = await ctx.hold('time.postpone', { triggerID: waitID, until: untilMs });

  await ctx.act(operation, { triggerID: waitID, ...input });

  const cards = await ctx.countOpenCards();

  expect({ held: held.kind, cards }).toStrictEqual({ held: 'asked', cards: 0 });
});

test('it closes the card to move a next time once the wait takes another schedule', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const waitID = await ctx.readWaitID(choreID);
  const held = await ctx.hold('time.skip', { triggerID: waitID });

  await ctx.act('chores.change', {
    choreID,
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['10:00'] } } },
    },
  });

  const cards = await ctx.countOpenCards();

  expect({ held: held.kind, cards }).toStrictEqual({ held: 'asked', cards: 0 });
});

test('#time.postpone moves the next time alone, and returns the next 3', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const waitID = await ctx.readWaitID(choreID);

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

    const choreID = await ctx.create('time.repeats', {
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
    });

    const waitID = await ctx.readWaitID(choreID);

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
  const choreID = await ctx.create('time.at', { at: Date.parse('2027-06-01T09:00Z') });
  const waitID = await ctx.readWaitID(choreID);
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

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const waitID = await ctx.readWaitID(choreID);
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

  const choreID = await ctx.create('time.repeats', {
    schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
  });

  const waitID = await ctx.readWaitID(choreID);

  await ctx.act('chores.stop', { choreID });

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

test('#time.now refuses and names the zone when the zone setting stops being an IANA zone', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  ctx.place.zone = 'Mars/Olympus';

  const result = await ctx.act('time.now', {});

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { code: 'unknown-zone', zone: 'Mars/Olympus' },
    sentence:
      'The time zone setting is Mars/Olympus, which is not an IANA zone, such as Australia/Sydney.',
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
      'every hour, on day 1 but only on Friday between 08:00 and 17:00 from Fri 1 Jan 2027 (Europe/Lisbon), skipping missed times',
  },
])('it says what a wait for $when.on asks for as "$words"', async (row) => {
  const ctx = await setupTest('2027-06-01T10:00Z');
  const words = await ctx.describeWhen(row.when);

  expect(words).toBe(row.words);
});

test('it tells a waiter when a time that came late was due', async () => {
  const ctx = await setupTest('2027-06-01T10:00Z');

  const dueAtMs = Date.parse('2027-06-01T11:00Z');
  const told: (number | null)[] = [];

  ctx.script.onPicked = (_tx, fired) => {
    told.push(fired.dueAtMs);

    return Promise.resolve();
  };

  await ctx.create('time.at', { at: dueAtMs });

  ctx.waitTo('2027-06-01T13:00Z');

  await ctx.passTo('2027-06-01T13:01Z');

  expect(told).toStrictEqual([dueAtMs]);
});
