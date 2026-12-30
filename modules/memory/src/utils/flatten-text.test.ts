import { expect, test } from 'bun:test';
import { flattenText } from './flatten-text.ts';

test('it joins the words with single spaces and trims the ends', () => {
  const flat = flattenText('  pond\tpump \n day ');

  expect(flat).toBe('pond pump day');
});
