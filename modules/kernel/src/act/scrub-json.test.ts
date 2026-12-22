import { expect, test } from 'bun:test';
import type { JsonValue } from '../core-tier/types.ts';
import { scrubJSON } from './scrub-json.ts';

test.each<[string, JsonValue, JsonValue]>([
  [
    'a text',
    { note: 'The gate code is 44715512.' },
    { note: 'The gate code is [secret removed].' },
  ],
  [
    'a number',
    { code: 44_715_512, beds: [3, 44_715_512] },
    { code: '[secret removed]', beds: [3, '[secret removed]'] },
  ],
  ['a longer number', { code: 9_447_155_120 }, { code: '9[secret removed]0' }],
  [
    'two field names, and keeps both values',
    { 'gate 44715512': 'first bed', 'gate 4471-5512': 'second bed' },
    { 'gate [secret removed]': 'first bed', 'gate [secret removed] 2': 'second bed' },
  ],
  [
    'field names beside one that reads like the replacement',
    { '4471-5512': 'first bed', '[secret removed]': 'second bed', '44715512!': 'third bed' },
    {
      '[secret removed] 2': 'first bed',
      '[secret removed]': 'second bed',
      '[secret removed]!': 'third bed',
    },
  ],
])('it cuts a secret from %s', (_case, value, scrubbed) => {
  expect(
    scrubJSON(value, (text) => text.replaceAll(/4471-?5512/gu, '[secret removed]')),
  ).toStrictEqual(scrubbed);
});

test('it keeps a value that holds no secret as it is', () => {
  const value = { name: 'north', beds: 3, isDug: true, crop: null, rows: [1.5, 'leeks'] };

  expect(scrubJSON(value, (text) => text)).toStrictEqual(value);
});

test('it scrubs the number that distinguishes two field names', () => {
  const value = { 'gate 44715512': 'north bed', 'gate 4471-5512': 'south bed' };

  expect(
    scrubJSON(value, (text) => text.replaceAll(/4471-?5512|\b2\b/gu, '[secret removed]')),
  ).toStrictEqual({
    'gate [secret removed]': 'north bed',
    'gate [secret removed] [secret removed]': 'south bed',
  });
});
