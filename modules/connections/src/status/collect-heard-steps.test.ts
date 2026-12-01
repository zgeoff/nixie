import { expect, test } from 'bun:test';
import { collectHeardSteps } from './collect-heard-steps';
import type { StatusStep } from './collect-status-events';

function setupTest() {
  return {
    buildStep: (sequence: number, step: StatusStep['step'], connection = 'conn-1'): StatusStep => ({
      sequence,
      atMs: sequence * 1000,
      connection,
      step,
    }),
  };
}

test('#collectHeardSteps leaves the steps of a connection that was never turned off', () => {
  const ctx = setupTest();
  const steps = [ctx.buildStep(1, { kind: 'needs_consent' }), ctx.buildStep(2, { kind: 'active' })];

  expect(collectHeardSteps(steps)).toStrictEqual(steps);
});

test('#collectHeardSteps drops a renewal that came while the connection was off', () => {
  const ctx = setupTest();
  const off = ctx.buildStep(1, { kind: 'disconnected' });
  const on = ctx.buildStep(3, { kind: 'turned_on' });

  const heard = collectHeardSteps([
    off,
    ctx.buildStep(2, { kind: 'active', wasAttending: true }),
    on,
  ]);

  expect(heard).toStrictEqual([off, on]);
});

test('#collectHeardSteps moves the break that stands at the turn on to the time of the turn on', () => {
  const ctx = setupTest();
  const off = ctx.buildStep(1, { kind: 'disconnected' });
  const on = ctx.buildStep(4, { kind: 'turned_on' });

  const heard = collectHeardSteps([
    off,
    ctx.buildStep(2, { kind: 'failing', reason: 'no_answer' }),
    ctx.buildStep(3, { kind: 'needs_consent' }),
    on,
  ]);

  expect(heard).toStrictEqual([off, on, { ...ctx.buildStep(4, { kind: 'needs_consent' }) }]);
});

test('#collectHeardSteps leaves no break standing after a renewal that ended it while off', () => {
  const ctx = setupTest();
  const off = ctx.buildStep(1, { kind: 'disconnected' });
  const on = ctx.buildStep(4, { kind: 'turned_on' });

  const heard = collectHeardSteps([
    off,
    ctx.buildStep(2, { kind: 'needs_consent' }),
    ctx.buildStep(3, { kind: 'active' }),
    on,
  ]);

  expect(heard).toStrictEqual([off, on]);
});

test('#collectHeardSteps keeps the steps of another connection while one is off', () => {
  const ctx = setupTest();
  const other = ctx.buildStep(2, { kind: 'needs_consent' }, 'conn-2');
  const off = ctx.buildStep(1, { kind: 'disconnected' });

  expect(collectHeardSteps([off, other])).toStrictEqual([off, other]);
});
