import { expect, test } from 'bun:test';
import { collectWiderPlaces } from './collect-wider-places.ts';

test.each([
  ['the same place', 'address sam@shop.example', ['address sam@shop.example']],
  ['a stored ASCII grant', 'address jo@bücher.example', ['address jo@xn--bcher-kva.example']],
  ['a stored Unicode grant', 'address jo@xn--bcher-kva.example', ['address jo@bücher.example']],
  ['any place of the kind', 'address sam@shop.example', ['address']],
  ['a pattern of any place of the kind', 'address *@shop.example', ['address']],
  ['a place that fits a pattern', 'address sam@shop.example', ['address *@shop.example']],
  ['a list named in both', 'address @known', ['address @known']],
  ['a site on plain https by its origin', 'host shop.example', ['origin https://shop.example']],
])('it leaves out %s', (_name, asked, had) => {
  expect(collectWiderPlaces([asked], had)).toStrictEqual([]);
});

test.each([
  ['another place', 'address kim@shop.example', ['address sam@shop.example']],
  ['any place of a kind', 'address', ['address *', 'address sam@shop.example']],
  ['a wider pattern', 'address *', ['address *@shop.example']],
  ['a pattern inside another', 'address s*@shop.example', ['address *@shop.example']],
  ['a list beside a pattern', 'address @known', ['address *']],
  ['a place that a list may hold', 'address sam@shop.example', ['address @known']],
  ['a place of another kind', 'host shop.example', ['address']],
  ['a site below another', 'host pay.shop.example', ['host shop.example']],
  ['a site on another port', 'origin https://shop.example:8443', ['host shop.example']],
  ['a place when there was none', 'host shop.example', []],
])('it names %s', (_name, asked, had) => {
  expect(collectWiderPlaces([asked], had)).toStrictEqual([asked]);
});
