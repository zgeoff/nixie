import { expect, test } from 'bun:test';
import { renderAddress } from './render-address.ts';

test.each([
  ['sam@shop.example', '<sam@shop.example>'],
  ['*@shop.example', '<*@shop.example>'],
  ['@known', '<@known>'],
  ['sam@sh\u{43E}p.example', '<sam@sh\u{43E}p.example> (<xn--shp-ted.example>)'],
  ['s\u{430}m@shop.example', '<sU+0430m@shop.example>'],
  ['sam@sh\u{43E}p*.example', '<sam@shU+043Ep*.example>'],
])('it shows %s as %s', (address, shown) => {
  expect(renderAddress(address, (text) => `<${text}>`)).toBe(shown);
});
