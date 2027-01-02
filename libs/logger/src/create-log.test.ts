import { expect, test } from 'bun:test';
import { createLog } from './create-log.ts';
import type { LogLevel } from './types.ts';

function setupTest(level: LogLevel = 'info') {
  const written: string[] = [];

  const log = createLog({
    write: (text) => {
      written.push(text);
    },
    clock: { now: () => Date.UTC(2027, 2, 2, 10, 15) },
    level,
  });

  return { written, log };
}

test('it writes one JSON line with the time and the event first', () => {
  const ctx = setupTest();

  ctx.log('step.committed', { threadID: 't-1', records: 3, isRetry: false, retryAtMs: null });

  expect(ctx.written).toStrictEqual([
    '{"time":"2027-03-02T10:15:00.000Z","event":"step.committed","threadID":"t-1","records":3,"isRetry":false,"retryAtMs":null}\n',
  ]);
});

test.each(['debug', 'warn', 'error'] as const)('it names the level %s after the event', (level) => {
  const ctx = setupTest('debug');

  ctx.log('pump.checked', { litres: 4 }, level);

  expect(ctx.written).toStrictEqual([
    `{"time":"2027-03-02T10:15:00.000Z","event":"pump.checked","level":"${level}","litres":4}\n`,
  ]);
});

test('it leaves the level out of an info line', () => {
  const ctx = setupTest();

  ctx.log('pump.checked', {}, 'info');

  expect(ctx.written).toStrictEqual([
    '{"time":"2027-03-02T10:15:00.000Z","event":"pump.checked"}\n',
  ]);
});

test('it never lets a field replace the time, the event or the level', () => {
  const ctx = setupTest();

  ctx.log('pump.failed', { time: 'never', event: 'other', level: 'debug' }, 'error');

  expect(ctx.written).toStrictEqual([
    '{"time":"2027-03-02T10:15:00.000Z","event":"pump.failed","level":"error"}\n',
  ]);
});

test("it writes no field that holds an object or a list, such as a message's text or a tool's result", () => {
  const ctx = setupTest();

  // As a caller with an untyped value would.
  Reflect.apply(ctx.log, undefined, [
    'turn.ended',
    {
      threadID: 't-1',
      content: [{ text: 'Is the ferry running?' }],
      result: { output: 'At nine.' },
    },
  ]);

  expect(ctx.written).toStrictEqual([
    '{"time":"2027-03-02T10:15:00.000Z","event":"turn.ended","threadID":"t-1"}\n',
  ]);
});

test('it writes no event below the threshold', () => {
  const ctx = setupTest('warn');

  ctx.log('start.retried', { attempt: 2 });
  ctx.log('start.retried', { attempt: 3 }, 'debug');

  expect(ctx.written).toStrictEqual([]);
});

test('it writes an event at the threshold and above it', () => {
  const ctx = setupTest('warn');

  ctx.log('start.retried', {}, 'warn');
  ctx.log('start.failed', {}, 'error');

  expect(ctx.written).toHaveLength(2);
});

test('it goes on when a line can not be written', () => {
  const log = createLog({
    write: () => {
      throw new Error('the output is closed');
    },
    clock: { now: () => 0 },
    level: 'info',
  });

  expect(() => {
    log('pump.checked');
  }).not.toThrow();
});
