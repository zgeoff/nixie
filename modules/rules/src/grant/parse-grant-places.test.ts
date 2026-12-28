import { expect, test } from 'bun:test';
import { parseGrantPlaces } from './parse-grant-places.ts';

function setupTest() {
  return {
    kinds: new Set(['address', 'host', 'origin', 'payment-frame', 'repository-host', 'room']),
  };
}

test.each([
  ['Address Sam@Shop.example', 'address sam@shop.example'],
  ['address Jo+**@*.example', 'address jo+**@*.example'],
  ['address **@*', 'address **@*'],
  [' address  *@BÜCHER.example ', 'address *@bücher.example'],
  ['address *@xn--bcher-kva.example', 'address *@xn--bcher-kva.example'],
  ['address Jo+News@bücher.example', 'address jo+news@bücher.example'],
  ['address Jo+News@xn--bcher-kva.example', 'address jo+news@xn--bcher-kva.example'],
  ['address jo@bücher.example.', 'address jo@bücher.example.'],
  ['host Shop.example.', 'host shop.example'],
  ['host bücher.example', 'host xn--bcher-kva.example'],
  ['repository-host Code.example.', 'repository-host code.example'],
  ['origin HTTPS://Shop.example:443', 'origin https://shop.example'],
  ['payment-frame https://sh\u{43E}p.example', 'payment-frame https://xn--shp-ted.example'],
  [
    'address sam@\u{646}\u{627}\u{645}\u{647}\u{200C}\u{627}\u{6CC}.example',
    'address sam@\u{646}\u{627}\u{645}\u{647}\u{200C}\u{627}\u{6CC}.example',
  ],
  ['address', 'address'],
  ['address @known', 'address @known'],
  ['room Kitchen', 'room Kitchen'],
])('it writes %s as %s', (line, place) => {
  const ctx = setupTest();

  expect(
    parseGrantPlaces([line], { placeLists: new Set(['@known']), kinds: ctx.kinds }),
  ).toStrictEqual({
    kind: 'parsed',
    places: [place],
  });
});

test('it lists a place once that was written in two ways', () => {
  const ctx = setupTest();

  const parsed = parseGrantPlaces(['address sam@shop.example', 'address SAM@shop.example'], {
    placeLists: new Set(),
    kinds: ctx.kinds,
  });

  expect(parsed).toStrictEqual({ kind: 'parsed', places: ['address sam@shop.example'] });
});

test.each([
  ['sam@shop.example', /Write its kind first/u],
  ['', /Write its kind first/u],
  ['address sam@shop.example\naddress *', /Write its kind first/u],
  ['address sam@shop.example\u{202E}', /Write its kind first/u],
  ['address sam\u{3164}@shop.example', /isn't a place/u],
  ['address sam\u{A0}@shop.example', /isn't a place/u],
  ['address *@é.a),except-sam(.bank.test', /isn't a place/u],
  ['address sam@shop.example,x', /isn't a place/u],
  ['address jo lee@post.example', /isn't a place/u],
  ['address jo@@post.example', /isn't a place/u],
  ['address jo lee@*.example', /isn't a place/u],
  ['address jo@@*.example', /isn't a place/u],
  ['address @*.example', /isn't a place/u],
  ['address jo/*@post.example', /isn't a place/u],
  ['address @post.example', /isn't a place/u],
  ['address jo/lee@post.example', /isn't a place/u],
  ['address jo@localhost', /isn't a place/u],
  ['address jo@1.2.3', /isn't a place/u],
  ['address jo@shop.example.', /isn't a place/u],
  ['address jo@shop.example/path', /isn't a place/u],
  ['address jo@sh%6Fp.example', /isn't a place/u],
  ['address jo@xn--a.example', /isn't a place/u],
  [`address ${'j'.repeat(65)}@post.example`, /isn't a place/u],
  [`address jo@${'p'.repeat(64)}.example`, /isn't a place/u],
  [`address jo@${'post.'.repeat(49)}example`, /isn't a place/u],
  ['address zoë@post.example', /isn't a place/u],
  ['address jo@＊.example', /isn't a place/u],
  ['address not.', /isn't a place/u],
  ['address except-sam.bank.test.', /isn't a place/u],
  ['room Kitchen\u{2800}', /isn't a place/u],
  ['address s\u{200C}am@shop.example', /isn't a place/u],
  ['room Kit\u{200D}chen', /isn't a place/u],
  ['phone-number +12025550123', /this grant doesn't support that kind of place/u],
  ['except bank.test', /this grant doesn't support that kind of place/u],
  ['read only', /this grant doesn't support that kind of place/u],
  ['none', /The kinds are address, host, origin, payment-frame, repository-host, room/u],
  ['Nowhere', /Leave places out/u],
  ['address @known', /No list of places is called @known\./u],
  ['host https://shop.example', /a host has no scheme/u],
  ['repository-host https://code.example/garden/gate.git', /a host has no scheme/u],
  ['origin shop.example', /an origin is a scheme/u],
])('it refuses %j, and says why', (line, reason) => {
  const ctx = setupTest();

  expect(
    parseGrantPlaces(['host shop.example', line], { placeLists: new Set(), kinds: ctx.kinds }),
  ).toStrictEqual({
    kind: 'invalid',
    sentence: expect.stringMatching(reason),
  });
});

test.each([
  [['room Café', 'room Cafe\u{301}'], ['room Café']],
  [
    ['room Cafe\u{301}', 'room Studio', 'room Café'],
    ['room Cafe\u{301}', 'room Studio'],
  ],
  [
    ['address jo@xn--bcher-kva.example', 'address jo@bücher.example'],
    ['address jo@xn--bcher-kva.example'],
  ],
  [
    ['address jo@bücher.example', 'address jo@xn--bcher-kva.example'],
    ['address jo@bücher.example'],
  ],
  [
    ['address *@bücher.example', 'address jo@xn--bcher-kva.example'],
    ['address *@bücher.example', 'address jo@xn--bcher-kva.example'],
  ],
  [
    ['address *@bücher.example', 'address jo@xn--bcher-kva.example', 'address jo@bücher.example'],
    ['address *@bücher.example', 'address jo@xn--bcher-kva.example'],
  ],
  [
    ['host', 'host except', 'host bank.test', 'address sam@shop.example'],
    ['host', 'address sam@shop.example'],
  ],
  [['host except-bank.test', 'host **'], ['host']],
  [['address *@shop.example', 'address except-sam@shop.example'], ['address *@shop.example']],
  [
    ['host shop.example', 'host seeds.example'],
    ['host shop.example', 'host seeds.example'],
  ],
])('it writes %j as %j, without what another place covers', (lines, places) => {
  const ctx = setupTest();

  expect(parseGrantPlaces(lines, { placeLists: new Set(), kinds: ctx.kinds })).toStrictEqual({
    kind: 'parsed',
    places,
  });
});
