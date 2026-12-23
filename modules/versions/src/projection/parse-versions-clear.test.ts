import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseVersionsClear } from './parse-versions-clear.ts';

test("it reads the change and the version beside a feature's own fields, and drops a field it does not know", () => {
  const clear = parseVersionsClear('garden.bed-written', {
    versions: { change: 'write', version: 1, stale: true },
    sun: 'full',
  });

  expect(clear).toStrictEqual({ change: 'write', version: 1 });
});

test.each([
  [{ change: 'edit' as const, version: 2, undoes: 'event-1' }],
  [{ change: 'retire' as const, version: 2 }],
  [{ change: 'restore' as const, version: 2 }],
  [{ change: 'flag' as const, version: 2, flag: 'watered', on: true }],
])('it reads the change %o, and drops a field it does not know', (change) => {
  const clear = parseVersionsClear('garden.bed-changed', { versions: { ...change, stale: true } });

  expect(clear).toStrictEqual(change);
});

test.each([
  [{ versions: { change: 'burn', version: 1 } }, 'versions.change'],
  [{ versions: { change: 'edit', version: 0 } }, 'versions.version'],
  [{ versions: { change: 'flag', version: 1, on: true } }, 'versions.flag'],
  [{ versions: { change: 'flag', version: 1, flag: 'watered' } }, 'versions.on'],
  [{}, 'versions'],
  [null, 'content'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseVersionsClear('garden.bed-edited', clear)).toThrowWithMessage(
    UnreadableEventError,
    `garden.bed-edited has no usable ${field}`,
  );
});
