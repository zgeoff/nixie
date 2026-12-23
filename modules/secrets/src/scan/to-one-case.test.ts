import { expect, test } from 'bun:test';
import { toOneCase } from './to-one-case.ts';

test.each([
  { text: 'Marrowfat-7', spelled: 'marrowfat-7' },
  { text: 'ΚΉΠΟΣ', spelled: 'κήποσ' },
  { text: 'κήπος', spelled: 'κήποσ' },
])('it spells $text as $spelled', (row) => {
  expect(toOneCase(row.text)).toBe(row.spelled);
});
