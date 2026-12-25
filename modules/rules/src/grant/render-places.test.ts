import { expect, test } from 'bun:test';
import { renderPlaces } from './render-places.ts';

test.each([
  ['address sam@shop.example', 'address sam@shop.example'],
  ['address @known', 'address "@known"'],
  ['address', 'any address'],
  ['host not', 'host "not"'],
  ['host not.', 'host "not."'],
  ['host except..', 'host "except.."'],
  ['origin https://shop.example', 'origin https://shop.example'],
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

test.each([
  [['host *.test', 'host except-bank*.test'], 'host "*.test", host "except-bank*.test"'],
  [['origin', 'host except.bank.test'], 'any origin, host "except.bank.test"'],
  [
    ['address *@bank.test', 'address except-sam@shop.example'],
    'address "*@bank.test", address "except-sam@shop.example"',
  ],
  [
    ['address *@bank.test', 'address *@é.except-sam.bank.test'],
    'address "*@bank.test", address "*@é.except-sam.bank.test" ("xn--9ca.except-sam.bank.test")',
  ],
  [['address @known', 'host only'], 'address "@known", host "only"'],
])('it quotes each name of %j, because one of them covers more than itself', (places, shown) => {
  expect(renderPlaces(places)).toBe(shown);
});
