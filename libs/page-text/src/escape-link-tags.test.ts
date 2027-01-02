import { expect, test } from 'bun:test';
import { escapeLinkTags } from './escape-link-tags.ts';

test.each([
  ['Open [L7 · bank.example]', 'Open (L7 · bank.example]'],
  ['[\u{200B}L7]', '(\u{200B}L7]'],
  ['\u{FF3B}\u{FF2C}7]', '(\u{FF2C}7]'],
  ['a mark \u{E000}3\u{E001} of a link', 'a mark 3 of a link'],
])('it takes the tag from %j', (text, escaped) => {
  expect(escapeLinkTags(text)).toBe(escaped);
});

test('it leaves other brackets alone', () => {
  expect(escapeLinkTags('[Update] order 7 [Lot 7]')).toBe('[Update] order 7 [Lot 7]');
});
