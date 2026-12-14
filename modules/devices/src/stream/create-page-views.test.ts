import { expect, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createPageViews } from './create-page-views';

function setupTest() {
  const clock = createFakeClock({ startMs: 1_000_000 });
  const views = createPageViews('desk', clock);

  const initial = {
    region: 'level',
    shown: 'lake.first',
    instance: 'lake',
    revision: 'first',
    inputs: { depth: 2 },
    untilMs: null,
  };

  const page = views.track([initial]).get(initial.region);

  invariant(page);

  const report = {
    page: page.id,
    view: crypto.randomUUID(),
    status: {
      inputKey: page.inputKey,
      handlers: ['onInputsChanged' as const],
    },
  };

  return { clock, views, initial, report };
}

test('it keeps the last received inputs while a new value is in flight', () => {
  const ctx = setupTest();

  ctx.views.record(ctx.report);

  const page = ctx.views.track([{ ...ctx.initial, inputs: { depth: 3 } }]).get('level');

  expect(page?.id).toBe(ctx.report.page);
  expect(page?.inputKey).not.toBe(ctx.report.status.inputKey);

  expect(ctx.views.read('lake')).toStrictEqual([
    {
      device: 'desk',
      region: 'level',
      shown: 'lake.first',
      revision: 'first',
      inputs: { depth: 2 },
      handlers: ['onInputsChanged'],
      reportedAtMs: 1_000_000,
    },
  ]);
});

test('it drops the old view after a new revision mounts', () => {
  const ctx = setupTest();

  ctx.views.record(ctx.report);
  ctx.views.track([{ ...ctx.initial, shown: 'lake.second', revision: 'second' }]);

  expect(ctx.views.read('lake')).toStrictEqual([]);
});

test('it drops reports for a mirrored tab that closed without sending an unmount', () => {
  const ctx = setupTest();

  ctx.views.record(ctx.report);
  ctx.clock.advance(120_000);

  expect(ctx.views.read('lake')).toStrictEqual([]);
});

test('it drops expired placements before the next layout arrives', () => {
  const ctx = setupTest();

  ctx.views.track([{ ...ctx.initial, untilMs: ctx.clock.now() + 100 }]);
  ctx.views.record(ctx.report);
  ctx.clock.advance(100);

  expect(ctx.views.read('lake')).toStrictEqual([]);
});

test.each([
  ['new inputs', { inputs: { depth: 9 } }],
  ['a new revision', { shown: 'lake.second', revision: 'second' }],
  ['an expired placement', { untilMs: 1_000_000 }],
])('it rejects a late report after %s', (_title, change) => {
  const ctx = setupTest();

  ctx.views.track([{ ...ctx.initial, ...change }]);

  const accepted = ctx.views.record(ctx.report);

  expect(accepted).toBeFalse();
});

test('it refuses a seventeenth view on one page', () => {
  const ctx = setupTest();

  for (let index = 0; index < 16; index += 1) {
    ctx.views.record({ ...ctx.report, view: crypto.randomUUID() });
  }

  const accepted = ctx.views.record(ctx.report);

  expect(accepted).toBeFalse();
  expect(ctx.views.read('lake')).toHaveLength(16);
});

test('it keeps a view available after a missed refresh', () => {
  const ctx = setupTest();

  ctx.views.record(ctx.report);
  ctx.clock.advance(80_001);

  expect(ctx.views.read('lake')).toHaveLength(1);
});
