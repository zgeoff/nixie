import { expect, test } from 'bun:test';
import { openSealedValue } from './open-sealed-value.ts';
import { sealValue } from './seal-value.ts';

function setupTest() {
  return { key: new Uint8Array(32).fill(7) };
}

test.each(['sow-deep', '\u{FEFF}sow-deep', '\u{FEFF}', 'grüne Bohne', ' '])(
  'it seals %j so that it opens as the same text',
  (value) => {
    const ctx = setupTest();
    const sealed = sealValue(ctx.key, 'shed/1', value);

    expect(openSealedValue(ctx.key, sealed)).toBe(value);
  },
);

test('it seals a value that opens as no other secret', () => {
  const ctx = setupTest();
  const sealed = sealValue(ctx.key, 'shed/1', 'sow-deep');

  expect(openSealedValue(ctx.key, { ...sealed, boundTo: 'shed/2' })).toBeNull();
});

test.each([
  ['an empty value', '', 'never empty'],
  ['half a character', 'sow\u{D83C}', 'broken character'],
])('it refuses %s, which would not open again', (_name, value, why) => {
  const ctx = setupTest();

  expect(() => sealValue(ctx.key, 'shed/1', value)).toThrow(why);
});
