import { expect, test } from 'bun:test';
import { maskRandomIDs } from './mask-random-ids.ts';

test.each([
  ['{"actionID":"2e60da16-e3c9-43b0-813a-6d4bbd6bb958"}', '{"actionID":"<uuid>"}'],
  [
    '<pasted id="cc566ef4b897">Sow them.</pasted id="cc566ef4b897">',
    '<pasted id="<hex>">Sow them.</pasted id="<hex>">',
  ],
  ['Waiting for approval as `zq00000002`.', 'Waiting for approval as `<id>`.'],
])('it masks the random ID in %p', (text, expected) => {
  expect(maskRandomIDs(text)).toStrictEqual(expected);
});

test.each([
  ['<owner-message id="11" from="your human">'],
  ['an hour is 3600000000000 ms long'],
  ['the word acceptedbeef1 holds 12 hex letters inside a longer word'],
  ['zq000000012 has one digit too many'],
])('it leaves %p as it is', (text) => {
  expect(maskRandomIDs(text)).toStrictEqual(text);
});
