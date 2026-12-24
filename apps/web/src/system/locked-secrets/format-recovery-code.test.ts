import { expect, test } from 'bun:test';
import { formatRecoveryCode } from './format-recovery-code.ts';
import { parseRecoveryCode } from './parse-recovery-code.ts';

test('it writes 32 bytes as 13 groups of 4 letters and digits', () => {
  const code = Uint8Array.fromBase64('CzBVep_E6Q4zWH2ix-wRNluApcrvFDleg6jN8hc8YYY', {
    alphabet: 'base64url',
  });

  expect(formatRecoveryCode(code)).toBe(
    'BMYF K6U7 YTUQ 4M2Y PWRM P3AR GZNY BJOK 54KD SXUD VDG7 EFZ4 MGDA',
  );
});

test.each([
  { title: 'bytes that are all zero', fill: 0 },
  { title: 'bytes that are all 255', fill: 255 },
  { title: 'bytes with the last bit set', fill: 1 },
])('it writes text that reads back as the same bytes, for $title', (row) => {
  const code = new Uint8Array(32).fill(row.fill);

  expect(parseRecoveryCode(formatRecoveryCode(code))).toStrictEqual(code);
});
