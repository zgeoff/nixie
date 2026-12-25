import { expect, test } from 'bun:test';
import { escapeLinkTags } from './escape-link-tags.ts';

test.each([
  ['See [L7 · quay.test/hire].', 'See (L7 · quay.test/hire].'],
  ['[l7]', '(l7]'],
  ['[ L7]', '( L7]'],
  ['[\u{200B}L\u{2060}7]', '(\u{200B}L\u{2060}7]'],
  ['[\u{34F}L7]', '(\u{34F}L7]'],
  ['[\u{3164}L\u{FE0F}7]', '(\u{3164}L\u{FE0F}7]'],
  ['\u{FF3B}\u{FF2C}\u{FF17}]', '(\u{FF2C}\u{FF17}]'],
  ['[Low water] at [6]', '[Low water] at [6]'],
])('it writes %p as %p', (text, escaped) => {
  expect(escapeLinkTags(text)).toBe(escaped);
});
