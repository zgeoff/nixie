import { expect, test } from 'bun:test';
import { maskShortIDs } from './mask-short-ids.ts';

test.each([
  [
    '<owner-message id="msg_zwv5" from="your human">',
    '<owner-message id="<id>" from="your human">',
  ],
  ['<dropped-image n="1" file="fle_5l67"/>', '<dropped-image n="1" file="<id>"/>'],
  ['{"kind":"set","reminderID":"rem_lh5q"}', '{"kind":"set","reminderID":"<id>"}'],
  ['{"itemID":"mem_92mm","shortID":"mem_92mm"}', '{"itemID":"<id>","shortID":"<id>"}'],
  ['{"source":"msg_799q"}', '{"source":"<id>"}'],
  ['Waiting for approval as `qst_7k2m`.', 'Waiting for approval as `<id>`.'],
  ['garden (1)  [mem_emlg] Beans', 'garden (1)  [<id>] Beans'],
  ['- 18:00 · Your human forgot message msg_5l67', '- 18:00 · Your human forgot message <id>'],
])('it masks the short ID in %p', (text, expected) => {
  expect(maskShortIDs(text)).toStrictEqual(expected);
});

test.each([
  ['<system-message id="000000000000">'],
  ['{"topic":"beans"}'],
  ['the shed key, msg_zwv5, is under the pot'],
  ['{"itemID":"mzwv5"}'],
  ['{"itemID":"msg_zwv"}'],
  ['{"itemID":"ms_zwv55"}'],
])('it leaves %p as it is', (text) => {
  expect(maskShortIDs(text)).toStrictEqual(text);
});
