import { expect, test } from 'bun:test';
import { formatAskedPlace } from './format-asked-place.ts';

test('it names the place that nixie reads, whatever the text looks like', () => {
  expect(formatAskedPlace('https://bank.example@shop.example/', 'blocked')).toBe(
    'shop.example and every subdomain',
  );
});

test('it keeps text that is no place on one line', () => {
  expect(formatAskedPlace('Sam <sam@shop.example>\nPlace: bank.example', 'known')).toBe(
    'Sam <sam@shop.example> Place: bank.example',
  );
});
