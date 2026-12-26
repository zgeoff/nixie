import { expect, test } from 'bun:test';
import { parseFingerprint } from './parse-fingerprint.ts';

test('it reads both digests from sha256sum output', () => {
  expect(
    parseFingerprint(`${'a'.repeat(64)}  nixie.db\n${'b'.repeat(64)}  keys.db\n`),
  ).toStrictEqual({
    kind: 'valid',
    fingerprint: { nixieDB: 'a'.repeat(64), keysDB: 'b'.repeat(64) },
  });
});

test('it reads digests whose names carry a folder or binary mark', () => {
  expect(
    parseFingerprint(`${'a'.repeat(64)} */stopped/v1/nixie.db\n${'b'.repeat(64)}  ./keys.db`),
  ).toStrictEqual({
    kind: 'valid',
    fingerprint: { nixieDB: 'a'.repeat(64), keysDB: 'b'.repeat(64) },
  });
});

test.each([
  ['a missing keys.db', `${'a'.repeat(64)}  nixie.db\n`],
  [
    'an extra file',
    `${'a'.repeat(64)}  nixie.db\n${'b'.repeat(64)}  keys.db\n${'a'.repeat(64)}  nixie.db-wal\n`,
  ],
  [
    'a repeated file',
    `${'a'.repeat(64)}  nixie.db\n${'b'.repeat(64)}  keys.db\n${'b'.repeat(64)}  keys.db\n`,
  ],
  ['a short digest', `abc  nixie.db\n${'b'.repeat(64)}  keys.db\n`],
  ['an uppercase digest', `${'A'.repeat(64)}  nixie.db\n${'b'.repeat(64)}  keys.db\n`],
  ['empty text', ''],
])('it refuses %s', (_case, text) => {
  expect(parseFingerprint(text)).toMatchObject({
    kind: 'invalid',
    refusal: { code: 'fingerprint-invalid' },
  });
});

test('it never repeats a malformed line in its refusal', () => {
  const parsed = parseFingerprint('SYNTHETIC-KEY-TEXT\n');

  expect(JSON.stringify(parsed)).not.toContain('SYNTHETIC-KEY-TEXT');
});
