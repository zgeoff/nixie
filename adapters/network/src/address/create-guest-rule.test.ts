import { expect, test } from 'bun:test';
import { createGuestRule } from './create-guest-rule.ts';

test('it refuses the denied ranges and the addresses this machine has at the time', () => {
  const own = ['198.41.0.9'];
  const rule = createGuestRule(['93.184.217.0/24'], () => own);

  const addresses = [
    '93.184.216.34',
    '93.184.217.1',
    '198.41.0.9',
    '::ffff:198.41.0.9',
    '10.0.0.7',
  ];

  const before = addresses.filter((address) => rule.check(address));

  own[0] = '93.184.216.34';

  const after = addresses.filter((address) => rule.check(address));

  expect({ before, after }).toStrictEqual({
    before: ['93.184.216.34'],
    after: ['198.41.0.9', '::ffff:198.41.0.9'],
  });
});
