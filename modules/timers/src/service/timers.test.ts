import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { DueTime } from './create-timer-use.ts';
import { timers } from './timers.ts';

interface BellScope {
  readonly name: string;
  readonly tables: object;
  readonly subjects: never;
}

async function setupTest() {
  const heard: string[] = [];
  const answers: { isFailing: boolean } = { isFailing: false };

  const buildBell = (name: string) => {
    const onDue = async (tx: WriteTx<BellScope>, due: DueTime): Promise<void> => {
      if (answers.isFailing) {
        throw new Error('the bell is stuck');
      }

      await tx.readSubjectState({ type: `${name}.bell`, id: due.key });

      heard.push(`${name} ${due.key} ${JSON.stringify(due.payload)}`);
    };

    const kit = defineFeature<object>()({
      name,
      subjects: {},
      migrations: [],
      uses: { due: timers.use<BellScope>({ onDue }) },
    });

    return { feature: kit.feature({ operations: {} }), due: kit.uses.due };
  };

  const build = () => {
    const church = buildBell('church');
    const school = buildBell('school');

    return {
      church,
      school,
      features: [church.feature, school.feature],
      services: [timers.create()],
    };
  };

  const first = build();

  const host = await startTestHost({
    features: first.features,
    services: first.services,
    startMs: 1_800_000_000_000,
  });

  return {
    ...first,
    host,
    heard,
    answers,
    build,
    runDue: () => host.runWorker('timers.due-timers'),

    // Starts a host on a feature that claims two timers.
    startTwoBells: (name: string) => {
      const kit = defineFeature<object>()({
        name,
        subjects: {},
        migrations: [],
        uses: {
          morning: timers.use<BellScope>({ onDue: () => Promise.resolve() }),
          evening: timers.use<BellScope>({ onDue: () => Promise.resolve() }),
        },
      });

      return startTestHost({
        features: [kit.feature({ operations: {} })],
        services: [timers.create()],
      });
    },
  };
}

test('it calls back the feature that set a time, under its own key', async () => {
  const ctx = await setupTest();

  const dueAtMs = ctx.host.clock.now() + 1000;

  await ctx.host.host.writePorts(async (wired) => {
    await ctx.church.due.at(wired, { key: 'noon', dueAtMs, payload: { rings: 12 } });
    await ctx.school.due.at(wired, { key: 'noon', dueAtMs, payload: { rings: 1 } });
    await ctx.school.due.cancel(wired, 'noon');
  });

  ctx.host.clock.advance(1000);

  await ctx.runDue();

  expect(ctx.heard).toStrictEqual(['church noon {"rings":12}']);
});

test('it keeps a time over a restart, and tries one again that failed', async () => {
  const ctx = await setupTest();

  await ctx.host.host.writePorts((wired) =>
    ctx.church.due.at(wired, { key: 'dusk', dueAtMs: ctx.host.clock.now(), payload: {} }),
  );

  ctx.answers.isFailing = true;

  await ctx.runDue();

  ctx.answers.isFailing = false;

  const next = ctx.build();

  const restarted = await ctx.host.restart(next.features, next.services);

  ctx.host.clock.advance(60 * 60_000);

  await restarted.runWorker('timers.due-timers');

  expect(ctx.heard).toStrictEqual(['church dusk {}']);
});

test('it compares the filled schedule only under the calling feature’s key', async () => {
  const ctx = await setupTest();

  const repeat = { frequency: 'weekly', byDay: ['wed', 'tue'], at: ['09:00'] } as const;
  const schedule = { repeat, zone: 'UTC', catchUp: 'once' } as const;

  await ctx.host.host.writePorts((wired) =>
    ctx.church.due.repeat(wired, { key: 'prime', schedule, payload: {} }),
  );

  const matches = await ctx.host.host.readPorts(async (wired) => ({
    same: await ctx.church.due.isSameSchedule(wired, 'prime', {
      ...schedule,
      repeat: { ...repeat, byDay: ['tue', 'wed'], starts: '2027-01-15' },
    }),
    changed: await ctx.church.due.isSameSchedule(wired, 'prime', {
      ...schedule,
      repeat: { ...repeat, starts: '2027-01-14' },
    }),
    other: await ctx.school.due.isSameSchedule(wired, 'prime', schedule),
    missing: await ctx.church.due.isSameSchedule(wired, 'missing', schedule),
  }));

  expect(matches).toStrictEqual({ same: true, changed: false, other: false, missing: false });
});

test('it repeats a time, and skips one', async () => {
  const ctx = await setupTest();

  const next = await ctx.host.host.writePorts(async (wired) => {
    await ctx.church.due.repeat(wired, {
      key: 'prime',
      schedule: {
        repeat: { frequency: 'daily', at: ['09:00'] },
        zone: 'owner',
        catchUp: 'once',
      },
      payload: {},
    });

    await ctx.church.due.skip(wired, 'prime');

    return ctx.church.due.readNext(wired, 'prime', 2);
  });

  expect(next.map((atMs) => new Date(atMs).toISOString())).toStrictEqual([
    '2027-01-16T09:00:00.000Z',
    '2027-01-17T09:00:00.000Z',
  ]);
});

test('it refuses a feature that names two timers', async () => {
  const ctx = await setupTest();

  await expect(ctx.startTwoBells('church')).rejects.toThrow(/church names two timers/u);
});
