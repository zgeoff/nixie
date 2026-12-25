import { expect, test } from 'bun:test';
import { maskRandomIDs } from './mask-random-ids.ts';

test.each([
  ['{"actionID":"2e60da16-e3c9-43b0-813a-6d4bbd6bb958"}', '{"actionID":"<uuid>"}'],
  [
    '<pasted id="cc566ef4b897">Sow them.</pasted id="cc566ef4b897">',
    '<pasted id="<hex>">Sow them.</pasted id="<hex>">',
  ],
  ['<dropped-image id="cc566ef4b897-12" n="12"/>', '<dropped-image id="<hex>" n="12"/>'],
  ['<tool-result fence="415926535897">', '<tool-result fence="<hex>">'],
  [
    '{"text":"(text from outside nixie, in the block fenced 0000000001a7-2)"}',
    '{"text":"(text from outside nixie, in the block fenced <hex>-2)"}',
  ],
  [
    '<tool-result fence="0000000001a7-2">\nSow them.\n</tool-result fence="0000000001a7-2">',
    '<tool-result fence="<hex>-2">\nSow them.\n</tool-result fence="<hex>-2">',
  ],
  ['Waiting for approval as `zq00000002`.', 'Waiting for approval as `<id>`.'],
])('it masks the random ID in %p', (text, expected) => {
  expect(maskRandomIDs(text)).toStrictEqual(expected);
});

test.each([
  ['<owner-message id="11" from="your human">'],
  ['call the nursery on +614123456789'],
  ['the seed code is decafbadbeef'],
  ['the bed by the fence, decafbadbeef-2'],
  ['zq000000012 has one digit too many'],
])('it leaves %p as it is', (text) => {
  expect(maskRandomIDs(text)).toStrictEqual(text);
});
