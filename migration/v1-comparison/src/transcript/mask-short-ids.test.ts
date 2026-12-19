import { expect, test } from 'bun:test';
import { maskShortIDs } from './mask-short-ids.ts';

test.each([
  ['<owner-message id="mzwv5" from="your human">', '<owner-message id="<id>" from="your human">'],
  ['{"kind":"set","reminderID":"rylh5"}', '{"kind":"set","reminderID":"<id>"}'],
  ['{"itemID":"i92mm","shortID":"i92mm"}', '{"itemID":"<id>","shortID":"<id>"}'],
])('it masks the short ID in %p', (text, expected) => {
  expect(maskShortIDs(text)).toStrictEqual(expected);
});

test.each([
  ['<system-message id="000000000000">'],
  ['{"topic":"beans"}'],
  ['the shed key, mzwv5, is under the pot'],
])('it leaves %p as it is', (text) => {
  expect(maskShortIDs(text)).toStrictEqual(text);
});
