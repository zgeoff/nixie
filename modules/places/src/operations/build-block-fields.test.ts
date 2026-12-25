import { expect, test } from 'bun:test';
import { buildBlockFields } from './build-block-fields.ts';

test('it names the site as the list keeps it, and what its block covers', () => {
  expect(buildBlockFields('https://bank.example@www.shop.example/')).toStrictEqual([
    { label: 'Place', value: 'shop.example' },
    { label: 'Covers', value: 'shop.example and every subdomain' },
  ]);
});

test('it names an address alone, because its block covers nothing else', () => {
  expect(buildBlockFields('Sam@Example.org')).toStrictEqual([
    { label: 'Place', value: 'sam@example.org' },
  ]);
});

test('it keeps text that is no place on one line', () => {
  expect(buildBlockFields('Sam <sam@shop.example>\nPlace: bank.example')).toStrictEqual([
    { label: 'Place', value: 'Sam <sam@shop.example> Place: bank.example' },
  ]);
});
