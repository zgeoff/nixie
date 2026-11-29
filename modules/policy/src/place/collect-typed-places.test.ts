import { expect, test } from 'bun:test';
import { collectTypedPlaces } from './collect-typed-places';

test('it names a typed domain with its subdomains', () => {
  expect(collectTypedPlaces(['Pull the chart from example.org'])).toStrictEqual([
    { kind: 'site', domain: 'example.org', subdomains: true },
  ]);
});

test('it names a typed public suffix without its subdomains', () => {
  expect(collectTypedPlaces(['I publish on github.io'])).toStrictEqual([
    { kind: 'site', domain: 'github.io', subdomains: false },
  ]);
});

test('it names the host of a typed URL with its subdomains', () => {
  expect(collectTypedPlaces(['see https://www.example.org/tides'])).toStrictEqual([
    { kind: 'site', domain: 'example.org', subdomains: true },
  ]);
});

test('it names a typed email address and not its domain', () => {
  expect(collectTypedPlaces(['write to sam@example.org'])).toStrictEqual([
    { kind: 'address', address: 'sam@example.org' },
  ]);
});
