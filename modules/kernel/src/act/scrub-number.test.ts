import { expect, test } from 'bun:test';
import { scrubNumber } from './scrub-number.ts';

test.each([
  { name: 'a long number that is a secret', value: 44_715_512, scrubbed: '[cut]' },
  { name: 'a negative one', value: -44_715_512, scrubbed: '-[cut]' },
  { name: 'a long number that holds none', value: 1_767_225_600_000, scrubbed: 1_767_225_600_000 },
  { name: 'a count that reads like a short code', value: 123, scrubbed: 123 },
  { name: 'a fraction that ends in one', value: 44_715.123, scrubbed: 44_715.123 },
])('it gives the right value for $name', (row) => {
  const scrubbed = scrubNumber(row.value, (text) => text.replaceAll(/44715512|\b123\b/gu, '[cut]'));

  expect(scrubbed).toBe(row.scrubbed);
});
