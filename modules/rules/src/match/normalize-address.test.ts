import { expect, test } from 'bun:test';
import { normalizeAddress } from './normalize-address.ts';

test.each([
  ['Sam@Shop.example', 'sam@shop.example'],
  [' sam@shop.example ', 'sam@shop.example'],
  ['sam@shop.example.', 'sam@shop.example'],
  ['ZOE\u{308}@shop.example', 'zoë@shop.example'],
  ['sam@BÜCHER.example', 'sam@bücher.example'],
  ['sam@xn--bcher-kva.example', 'sam@bücher.example'],
  ['*@Shop.example', '*@shop.example'],
  ['*@*.Shop.example', '*@*.shop.example'],
  ['*Shop.example', '*shop.example'],
  ['*ÜCHER.example', '*ücher.example'],
  ['*', '*'],
  ['+44 7700 900123', '+44 7700 900123'],
])('it writes %j as %j', (written, address) => {
  expect(normalizeAddress(written)).toBe(address);
});
