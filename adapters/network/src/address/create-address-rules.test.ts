import { expect, test } from 'bun:test';
import { createAddressRules } from './create-address-rules.ts';

// The machine's own addresses, and what the deployment denies.
function setupTest() {
  return createAddressRules({
    hostAddresses: ['192.168.7.7', '93.184.216.9', 'fd00::7'],
    deniedRanges: ['93.184.0.0/24', '10.66.0.0/16', '2606:2800::/32'],
  });
}

test.each([
  { name: 'a public address', address: '93.184.216.34' },
  { name: 'a public IPv6 address', address: '2606:4700::1111' },
])('it lets a place with no range resolve to $name', (row) => {
  const makeRule = setupTest();

  const refusals = [true, false].map((isSecure) =>
    makeRule({ within: [null], isLocal: false, isSecure })(row.address),
  );

  expect(refusals).toStrictEqual([null, null]);
});

test.each([
  { name: 'a private address', address: '10.0.0.7', refusal: 'which is not a public address' },
  { name: 'loopback', address: '127.0.0.1', refusal: 'which is not a public address' },
  {
    name: "the machine's own public address",
    address: '93.184.216.9',
    refusal: 'which is not a public address',
  },
  { name: 'a denied address', address: '93.184.0.4', refusal: 'which is in a denied range' },
  {
    name: 'a denied address inside an IPv6 one',
    address: '::ffff:93.184.0.4',
    refusal: 'which is in a denied range',
  },
  {
    name: 'a denied IPv6 address',
    address: '2606:2800::7',
    refusal: 'which is in a denied range',
  },
  {
    name: 'an address with a zone',
    address: 'fe80::1%eth0',
    refusal: 'which is not a public address',
  },
  { name: 'no address at all', address: 'shed.test', refusal: 'which is not a public address' },
])('it keeps a place with no range from $name', (row) => {
  const makeRule = setupTest();
  const findRefusal = makeRule({ within: [null], isLocal: false, isSecure: true });

  expect(findRefusal(row.address)).toBe(row.refusal);
});

test.each([
  { address: '192.168.1.20', refusal: null },
  { address: '192.168.2.20', refusal: 'which is outside the range 192.168.1.0/24' },
  { address: '93.184.216.34', refusal: 'which is outside the range 192.168.1.0/24' },
])('it answers $refusal for $address and the range 192.168.1.0/24', (row) => {
  const makeRule = setupTest();
  const findRefusal = makeRule({ within: ['192.168.1.0/24'], isLocal: false, isSecure: false });

  expect(findRefusal(row.address)).toBe(row.refusal);
});

test('it lets a place that was allowed in two ranges resolve to either', () => {
  const makeRule = setupTest();

  const findRefusal = makeRule({
    within: ['192.168.1.0/24', 'fd12::/16', null],
    isLocal: false,
    isSecure: true,
  });

  expect(
    ['192.168.1.4', 'fd12::4', '93.184.216.34', '10.0.0.7'].map((address) => findRefusal(address)),
  ).toStrictEqual([null, null, null, 'which is not a public address']);
});

test.each([
  { name: 'loopback', address: '127.0.0.1' },
  { name: 'loopback on IPv6', address: '::1' },
  { name: "the machine's own address", address: '192.168.7.7' },
  { name: "the machine's own IPv6 address", address: 'fd00::7' },
])('it lets a local origin resolve to $name', (row) => {
  const makeRule = setupTest();

  const refusals = [true, false].map((isSecure) =>
    makeRule({ within: [null], isLocal: true, isSecure })(row.address),
  );

  expect(refusals).toStrictEqual([null, null]);
});

test('it keeps plain http to a local origin on this machine', () => {
  const makeRule = setupTest();
  const findRefusal = makeRule({ within: [null], isLocal: true, isSecure: false });

  expect(['93.184.216.34', '192.168.1.4'].map((address) => findRefusal(address))).toStrictEqual([
    'which is not an address of this machine',
    'which is not an address of this machine',
  ]);
});

test('it keeps plain http to a local origin on this machine, whatever range came with it', () => {
  const makeRule = setupTest();
  const findRefusal = makeRule({ within: ['192.168.1.0/24'], isLocal: true, isSecure: false });

  expect(findRefusal('192.168.1.4')).toBe('which is outside the range 192.168.1.0/24');
});

test('it keeps a local origin from a translator that carries an address of this machine', () => {
  const makeRule = setupTest();
  const findRefusal = makeRule({ within: [null], isLocal: true, isSecure: false });

  expect(
    ['64:ff9b::7f00:1', '64:ff9b::c0a8:707', '::ffff:127.0.0.1'].map((address) =>
      findRefusal(address),
    ),
  ).toStrictEqual([
    'which is not an address of this machine',
    'which is not an address of this machine',
    null,
  ]);
});

test('it keeps plain http from a public address in a range', () => {
  const makeRule = setupTest();
  const place = { within: ['93.184.216.34/32'], isLocal: false };

  const refusals = [true, false].map((isSecure) =>
    makeRule({ ...place, isSecure })('93.184.216.34'),
  );

  expect(refusals).toStrictEqual([null, 'which is outside the range 93.184.216.34/32']);
});

test('it reads a denied range of IPv4 addresses that is written as IPv6 ones', () => {
  const makeRule = createAddressRules({
    hostAddresses: [],
    deniedRanges: ['::ffff:192.168.56.0/120'],
  });

  const findRefusal = makeRule({ within: ['192.168.0.0/16'], isLocal: false, isSecure: true });

  expect(
    ['192.168.56.20', '::ffff:192.168.56.20', '192.168.57.20'].map((address) =>
      findRefusal(address),
    ),
  ).toStrictEqual(['which is in a denied range', 'which is in a denied range', null]);
});

test('it keeps a local origin from a denied range', () => {
  const makeRule = createAddressRules({ hostAddresses: [], deniedRanges: ['127.0.0.0/8'] });
  const findRefusal = makeRule({ within: [null], isLocal: true, isSecure: false });

  expect(findRefusal('127.0.0.1')).toBe('which is in a denied range');
});

test.each(['10.0.0.0/33', 'not-a-range', '10.0.0.0/x'])(
  'it refuses to start with the range %s',
  (range) => {
    expect(() => createAddressRules({ hostAddresses: [], deniedRanges: [range] })).toThrow(
      `${range} is not an address or a network`,
    );

    expect(() => createAddressRules({ hostAddresses: [range], deniedRanges: [] })).toThrow(
      `${range} is not an address or a network`,
    );
  },
);
