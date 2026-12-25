import { expect, test } from 'bun:test';
import { renderCardEntry } from './render-card-entry.ts';

test.each([
  ['shop.example', 'shop.example'],
  ['none', '"none"'],
  ['To', '"To"'],
  ['except', '"except"'],
  ['except.example', 'except.example'],
  ['soil care', '"soil care"'],
])('it shows %s as %s', (text, shown) => {
  expect(renderCardEntry(text)).toBe(shown);
});
