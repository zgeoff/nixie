import { expect, test } from 'bun:test';
import { holdWrittenFile } from './hold-written-file.ts';

function setupTest() {
  const controller = new AbortController();

  const removed: string[] = [];

  return {
    controller,
    removed,
    hold: () =>
      holdWrittenFile(() => {
        removed.push('log.db');
      }, controller.signal),
  };
}

test('it keeps the file through a stop that comes after the keep', () => {
  const ctx = setupTest();
  const held = ctx.hold();
  const isKept = held.keep();

  ctx.controller.abort();

  expect({ isKept, removed: ctx.removed }).toStrictEqual({ isKept: true, removed: [] });
});

test('it removes the file on a stop before the keep, and the keep says so', () => {
  const ctx = setupTest();
  const held = ctx.hold();

  ctx.controller.abort();

  expect({ isKept: held.keep(), removed: ctx.removed }).toStrictEqual({
    isKept: false,
    removed: ['log.db'],
  });
});

test('it removes the file at once when nixie has already stopped', () => {
  const ctx = setupTest();

  ctx.controller.abort();

  const held = ctx.hold();

  expect({ isKept: held.keep(), removed: ctx.removed }).toStrictEqual({
    isKept: false,
    removed: ['log.db'],
  });
});
