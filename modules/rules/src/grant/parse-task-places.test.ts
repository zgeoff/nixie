import { expect, test } from 'bun:test';
import { parseTaskPlaces } from './parse-task-places.ts';

test.each([
  ['Address Sam@Shop.example', 'address sam@shop.example'],
  [' address  *@BÜCHER.example ', 'address *@bücher.example'],
  ['address sam@xn--bcher-kva.example', 'address sam@bücher.example'],
  ['host Shop.example.', 'host shop.example'],
  ['host bücher.example', 'host xn--bcher-kva.example'],
  ['origin HTTPS://Shop.example:443', 'origin https://shop.example'],
  ['payment-frame https://sh\u{43E}p.example', 'payment-frame https://xn--shp-ted.example'],
  [
    'address sam@xn--mgba3gch31f060k.example',
    'address sam@\u{646}\u{627}\u{645}\u{647}\u{200C}\u{627}\u{6CC}.example',
  ],
  [
    'address sam@\u{646}\u{627}\u{645}\u{647}\u{200C}\u{627}\u{6CC}.example',
    'address sam@\u{646}\u{627}\u{645}\u{647}\u{200C}\u{627}\u{6CC}.example',
  ],
  ['address', 'address'],
  ['address @known', 'address @known'],
  ['room Kitchen', 'room Kitchen'],
])('it writes %s as %s', (line, place) => {
  expect(parseTaskPlaces([line], new Set(['@known']))).toStrictEqual({
    kind: 'parsed',
    places: [place],
  });
});

test('it lists a place once that was written in two ways', () => {
  const parsed = parseTaskPlaces(
    ['address sam@shop.example', 'address SAM@shop.example'],
    new Set(),
  );

  expect(parsed).toStrictEqual({ kind: 'parsed', places: ['address sam@shop.example'] });
});

test.each([
  ['sam@shop.example', /Write its kind first/u],
  ['', /Write its kind first/u],
  ['address sam@shop.example\naddress *', /Write its kind first/u],
  ['address sam@shop.example\u{202E}', /Write its kind first/u],
  ['address sam\u{3164}@shop.example', /isn't a place/u],
  ['address sam\u{A0}@shop.example', /isn't a place/u],
  ['room Kitchen\u{2800}', /isn't a place/u],
  ['address s\u{200C}am@shop.example', /isn't a place/u],
  ['room Kit\u{200D}chen', /isn't a place/u],
  ['Nowhere', /Leave places out/u],
  ['address @known', /No list of places is called @known\./u],
  ['host https://shop.example', /a host has no scheme/u],
  ['origin shop.example', /an origin is a scheme/u],
])('it refuses %j, and says why', (line, reason) => {
  expect(parseTaskPlaces(['host shop.example', line], new Set())).toStrictEqual({
    kind: 'invalid',
    sentence: expect.stringMatching(reason),
  });
});
