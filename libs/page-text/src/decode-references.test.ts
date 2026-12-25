import { expect, test } from 'bun:test';
import { decodeReferences } from './decode-references.ts';

test.each([
  ['a name', 'Tides &amp; currents', 'Tides & currents'],
  ['the first and last of the Latin names', '[&nbsp;] &yuml;', '[\u{A0}] ÿ'],
  ['names that differ in case', '&Eacute;&eacute; &dagger;&Dagger;', 'Éé †‡'],
  ['the name of a quote', 'the harbour&rsquo;s &ldquo;wall&rdquo;', 'the harbour’s “wall”'],
  ['a decimal number', 'the harbour&#39;s', "the harbour's"],
  ['a hex number', '&#x2014;&#X2014;', '——'],
  ['a number past the first plane', '&#128674;', '🚢'],
  ['a number that HTML reads as windows-1252', '&#146;', '’'],
  ['a number that names no character', '&#xD800;&#0;&#x110000;', '\u{FFFD}\u{FFFD}\u{FFFD}'],
  ['an old name with no semicolon', 'fish &amp chips &copy2026', 'fish & chips ©2026'],
  ['a newer name with no semicolon', 'wide &mdash gap', 'wide &mdash gap'],
  ['an unknown name', '&unknownx; &constructor;', '&unknownx; &constructor;'],
  ['a decoded reference once', '&amp;lt;b&amp;gt;', '&lt;b&gt;'],
  ['a lone ampersand', 'salt & pepper &; &#;', 'salt & pepper &; &#;'],
])('it decodes %s', (_, html, text) => {
  expect(decodeReferences(html)).toBe(text);
});
