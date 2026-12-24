import { expect, test } from 'bun:test';
import { openLockedValue } from './open-locked-value.ts';
import { sealLockedValue } from './seal-locked-value.ts';

function setupTest() {
  return { key: new Uint8Array(32).fill(7) };
}

test.each(['sow-deep', '\u{FEFF}sow-deep', '\u{FEFF}', 'grüne Bohne', ' '])(
  'it seals %j so that it opens as the same text',
  (value) => {
    const ctx = setupTest();
    const locked = sealLockedValue(ctx.key, 'shed/1', value);

    expect(openLockedValue(ctx.key, locked)).toBe(value);
  },
);

test('it seals a value that opens as no other secret', () => {
  const ctx = setupTest();
  const locked = sealLockedValue(ctx.key, 'shed/1', 'sow-deep');

  expect(openLockedValue(ctx.key, { ...locked, boundTo: 'shed/2' })).toBeNull();
});

test.each([
  ['an empty value', '', 'never empty'],
  ['half a character', 'sow\u{D83C}', 'broken character'],
])('it refuses %s, which would not open again', (_name, value, why) => {
  const ctx = setupTest();

  expect(() => sealLockedValue(ctx.key, 'shed/1', value)).toThrow(why);
});
