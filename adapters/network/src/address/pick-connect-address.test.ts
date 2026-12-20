import { expect, test } from 'bun:test';
import { makeAddressCheck } from './make-address-check.ts';
import { pickConnectAddress } from './pick-connect-address.ts';

function setupTest() {
  return { check: makeAddressCheck([]), refusal: 'which is not a public address' };
}

test.each([
  {
    label: 'no address',
    addresses: [],
    expected: { kind: 'refused', reason: 'maps.test resolves to no address' },
  },
  {
    label: 'a non-public address',
    addresses: ['10.0.0.7'],
    expected: {
      kind: 'refused',
      reason: 'maps.test resolves to 10.0.0.7, which is not a public address',
    },
  },
  {
    label: 'a non-public address among public ones',
    addresses: ['93.184.216.34', '10.0.0.7'],
    expected: {
      kind: 'refused',
      reason: 'maps.test resolves to 10.0.0.7, which is not a public address',
    },
  },
  {
    label: 'a loopback IPv6 address',
    addresses: ['::1'],
    expected: {
      kind: 'refused',
      reason: 'maps.test resolves to ::1, which is not a public address',
    },
  },
  {
    label: 'only public IPv6 addresses',
    addresses: ['2606:4700::1111', '2606:4700::1001'],
    expected: { kind: 'connect', address: '2606:4700::1111' },
  },
  {
    label: 'a public IPv4 address',
    addresses: ['93.184.216.34'],
    expected: { kind: 'connect', address: '93.184.216.34' },
  },
  {
    label: 'an IPv6 address listed before an IPv4 one',
    addresses: ['2606:4700::1111', '93.184.216.34'],
    expected: { kind: 'connect', address: '93.184.216.34' },
  },
])('it picks for $label', (row) => {
  expect(pickConnectAddress('maps.test', row.addresses, setupTest())).toStrictEqual(row.expected);
});

test('it connects to the IPv4 address of a host that lists an IPv6 address first', () => {
  const picked = pickConnectAddress('maps.test', ['2606:4700::1111', '93.184.216.34'], setupTest());

  expect(picked).toStrictEqual({ kind: 'connect', address: '93.184.216.34' });
});

test('it connects to the IPv6 address of a public host that has only IPv6 addresses', () => {
  const picked = pickConnectAddress('maps.test', ['2606:4700::1111'], setupTest());

  expect(picked).toStrictEqual({ kind: 'connect', address: '2606:4700::1111' });
});
