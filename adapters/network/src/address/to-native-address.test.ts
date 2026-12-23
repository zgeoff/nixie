import { expect, test } from 'bun:test';
import { toNativeAddress } from './to-native-address.ts';

test('it reads an IPv4 address out of the IPv6 form that maps it', () => {
  expect(toNativeAddress({ family: 6, value: 0xff_ff_c0_a8_01_14n })).toStrictEqual({
    family: 4,
    value: 0xc0_a8_01_14n,
  });
});

test.each([
  { name: 'an IPv4 address', address: { family: 4, value: 0xc0_a8_01_14n } as const },
  { name: 'loopback on IPv6', address: { family: 6, value: 1n } as const },
])('it leaves $name as it is', (row) => {
  expect(toNativeAddress(row.address)).toStrictEqual(row.address);
});
