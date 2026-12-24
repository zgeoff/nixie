import { expect, test } from 'bun:test';
import { parseV1Pattern } from './parse-v1-pattern.ts';

test.each([
  ['shop.example', { text: 'shop.example', kind: 'site' }],
  ['www.Shop.example', { text: 'shop.example', kind: 'site' }],
  ['*.shop.example', { text: '*.shop.example', kind: 'site' }],
  ['co.uk', { text: 'co.uk', kind: 'site' }],
  ['2001:db8::7', { text: '[2001:db8::7]', kind: 'site' }],
  ['*@shop.example', { text: '@shop.example', kind: 'mail-domain' }],
  ['*@*.shop.example', { text: '@*.shop.example', kind: 'mail-domain' }],
  ['*@bücher.example', { text: '@xn--bcher-kva.example', kind: 'mail-domain' }],
  ['Sam@Shop.example', { text: 'sam@shop.example', kind: 'address' }],
  ['+447700900123', { text: '+447700900123', kind: 'number' }],
] as const)('it reads %s as v2 keeps it', (pattern, expected) => {
  expect(parseV1Pattern(pattern)).toStrictEqual(expected);
});

test.each(['chat:12345', 'Chat:robin', '*shop*', '*.co.uk', 'the garden shed', ''])(
  'it reads no place from %j',
  (pattern) => {
    expect(parseV1Pattern(pattern)).toBeNull();
  },
);
