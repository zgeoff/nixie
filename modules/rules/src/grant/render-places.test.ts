import { expect, test } from 'bun:test';
import { renderPlaces } from './render-places.ts';

test.each([
  ['address sam@shop.example', 'address sam@shop.example'],
  ['address @known', 'address @known'],
  ['address', 'any address'],
  ['address sam@sh\u{43E}p.example', 'address "sam@sh\u{43E}p.example" (xn--shp-ted.example)'],
  ['address s\u{430}m@shop.example', 'address "sU+0430m@shop.example"'],
  ['room Kitchen, host shop.example', 'room "Kitchen, host shop.example"'],
])('it shows %s as %s', (place, shown) => {
  expect(renderPlaces([place])).toBe(shown);
});

test('it lists each place, in the order they came', () => {
  const shown = renderPlaces(['host seeds.test', 'address sam@shop.example']);

  expect(shown).toBe('host seeds.test, address sam@shop.example');
});
