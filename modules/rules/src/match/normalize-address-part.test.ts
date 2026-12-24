import { expect, test } from 'bun:test';
import { normalizeAddressPart } from './normalize-address-part.ts';

test.each([
  ['Sam@', 'sam@'],
  ['@Shop.', '@shop.'],
  ['@163', '@163'],
  ['kim@163.C', 'kim@163.c'],
  ['@\u{FF11}\u{FF16}\u{FF13}.com', '@163.com'],
  ['@1\u{200B}63.com', '@163.com'],
  ['@\u{FF05}.com', '@\u{FF05}.com'],
  ['@*.Shop', '@*.shop'],
  ['@10.0', '@10.0'],
  ['@BÜCHER.ex', '@bücher.ex'],
  ['@xn--bcher-kva.', '@bücher.'],
  ['@shop\u{3002}ex', '@shop.ex'],
  ['ZOE\u{308}@', 'zoë@'],
  ['Sam', 'sam'],
])('it writes the part %s as %s', (part, form) => {
  expect(normalizeAddressPart(part)).toBe(form);
});
