import { expect, test } from 'bun:test';
import { escapeAttribute } from './escape-attribute.ts';

test.each([
  { value: 'a"b.pdf', escaped: 'a&quot;b.pdf' },
  { value: '<b>&.pdf', escaped: '&lt;b>&amp;.pdf' },
  { value: 'a\nb\u{2028}c', escaped: 'a&#10;b&#8232;c' },
])('it escapes $value', (row) => {
  expect(escapeAttribute(row.value)).toBe(row.escaped);
});
