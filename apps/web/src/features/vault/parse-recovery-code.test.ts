import { expect, test } from 'bun:test';
import { parseRecoveryCode } from './parse-recovery-code.ts';

test.each([
  { title: 'without spaces', text: 'BMYFK6U7YTUQ4M2YPWRMP3ARGZNYBJOK54KDSXUDVDG7EFZ4MGDA' },
  {
    title: 'in groups of 4',
    text: 'BMYF K6U7 YTUQ 4M2Y PWRM P3AR GZNY BJOK 54KD SXUD VDG7 EFZ4 MGDA',
  },
  {
    title: 'in lower case with spaces around it',
    text: '  bmyf k6u7 ytuq 4m2y pwrm p3ar gzny bjok 54kd sxud vdg7 efz4 mgda\n',
  },
])('it returns the 32 bytes of a code typed $title', (row) => {
  const bytes = parseRecoveryCode(row.text);

  expect(bytes?.toBase64({ alphabet: 'base64url', omitPadding: true })).toBe(
    'CzBVep_E6Q4zWH2ix-wRNluApcrvFDleg6jN8hc8YYY',
  );
});

test.each([
  { title: 'empty text', text: '' },
  {
    title: 'a code that lost its last letter',
    text: 'BMYFK6U7YTUQ4M2YPWRMP3ARGZNYBJOK54KDSXUDVDG7EFZ4MGD',
  },
  {
    title: 'a code with one letter too many',
    text: 'BMYFK6U7YTUQ4M2YPWRMP3ARGZNYBJOK54KDSXUDVDG7EFZ4MGDAA',
  },
  {
    title: 'a digit that base32 has no letter for',
    text: 'BMYFK6U7YTUQ4M2YPWRMP3ARGZNYBJOK54KDSXUDVDG7EFZ4MGD1',
  },
  {
    title: 'a last letter that sets a padding bit',
    text: 'BMYFK6U7YTUQ4M2YPWRMP3ARGZNYBJOK54KDSXUDVDG7EFZ4MGDB',
  },
])('it returns null for $title', (row) => {
  expect(parseRecoveryCode(row.text)).toBeNull();
});
