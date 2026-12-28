import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestStack } from '../../apps/nixie/src/test-utils/create-test-stack.ts';
import { createCounter } from './create-counter.ts';

function setupTest(at: string) {
  const stack = createTestStack();
  const directory = mkdtempSync(join(tmpdir(), 'counter-'));

  stack.defer(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const path = join(directory, 'count.json');

  const open = () =>
    createCounter(
      path,
      { day: 1, month: 10 },
      () => Date.parse(at),
      () => {},
    );

  return { path, open };
}

test('it refuses admission without clearing spend when the daily reset is early', () => {
  const ctx = setupTest('2028-02-29T12:00Z');
  const counter = ctx.open();

  counter.admit('forward');
  counter.count(1, 'cut', false);

  const damaged = readFileSync(ctx.path, 'utf8').replace('2028-03-01T', '2028-02-29T');

  writeFileSync(ctx.path, damaged);

  const refusal = counter.admit('check');

  expect(refusal?.status).toBe(503);
  expect(readFileSync(ctx.path, 'utf8')).toBe(damaged);
});

test.each([
  { day: { start: '2028-02-30', resetsAt: '2028-03-02T00:00Z' } },
  { day: { resetsAt: '2028-03-01T00:00:00.0001Z' } },
  { day: { resetsAt: '2028-03-02T00:00Z' } },
  { day: { start: '2028-03-01', resetsAt: '2028-03-02T00:00Z' } },
  { month: { start: '2028-02-02' } },
  { month: { resetsAt: '2028-02-29T00:00Z' } },
])('it rejects inconsistent route periods on startup, case %#', (row) => {
  const ctx = setupTest('2028-02-29T12:00Z');

  const day = {
    start: '2028-02-29',
    resetsAt: '2028-03-01T00:00Z',
    micros: 0,
    raise: null,
    trippedAt: null,
  };

  const month = { ...day, start: '2028-02-01' };

  const store = {
    version: 4,
    providers: { anthropic: { day, month } },
    routes: { preview: { day: { ...day, ...row.day }, month: { ...month, ...row.month } } },
    sandboxes: {},
  };

  writeFileSync(ctx.path, JSON.stringify(store));

  expect(ctx.open).toThrow('Invalid preview counter');
});

test('it resets an expired day and keeps the monthly limit with legacy UTC timestamps', () => {
  const ctx = setupTest('2028-02-29T00:00Z');

  const day = {
    start: '2028-02-28',
    resetsAt: '2028-02-29T00:00Z',
    micros: 10_000_000,
    raise: null,
    trippedAt: null,
  };

  const month = { ...day, start: '2028-02-01', resetsAt: '2028-03-01T00:00:00.000000Z' };

  const store = {
    version: 4,
    providers: { anthropic: { day, month } },
    routes: { preview: { day, month } },
    sandboxes: {},
  };

  writeFileSync(ctx.path, JSON.stringify(store));

  const refusal = ctx.open().admit('check');

  expect(refusal?.status).toBe(403);
  expect(readFileSync(ctx.path, 'utf8')).toContain('"start":"2028-02-29"');
});
