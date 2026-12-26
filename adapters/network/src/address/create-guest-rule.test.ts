import { expect, test } from 'bun:test';
import { createGuestRule } from './create-guest-rule.ts';

test("it refuses the denied ranges, the host's addresses and those this machine has at the time", () => {
  const own = ['198.41.0.9'];
  const settings = { hostAddresses: ['93.184.218.1'], deniedRanges: ['93.184.217.0/24'] };
  const findRefusal = createGuestRule(settings, () => own);

  const addresses = [
    '93.184.216.34',
    '93.184.217.1',
    '93.184.218.1',
    '198.41.0.9',
    '::ffff:198.41.0.9',
    '10.0.0.7',
  ];

  const before = addresses.filter((address) => findRefusal(address) === null);

  own[0] = '93.184.216.34';

  const after = addresses.filter((address) => findRefusal(address) === null);

  expect({ before, after }).toStrictEqual({
    before: ['93.184.216.34'],
    after: ['198.41.0.9', '::ffff:198.41.0.9'],
  });
});
