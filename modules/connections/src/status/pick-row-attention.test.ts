import { expect, test } from 'bun:test';
import { pickRowAttention } from './pick-row-attention';

test.each([
  {
    title: 'a working connection',
    binding: 'enabled',
    status: 'active',
    turnedOffAt: null,
    expected: null,
  },
  {
    title: 'a connection the user turned off',
    binding: 'enabled',
    status: 'active',
    turnedOffAt: 1_795_000_000_000,
    expected: 'disconnected',
  },
  {
    title: 'a connection under Forget that was turned off',
    binding: 'removing',
    status: 'forgotten',
    turnedOffAt: 1_795_000_000_000,
    expected: null,
  },
  {
    title: 'a failing connection',
    binding: 'enabled',
    status: 'failing',
    turnedOffAt: null,
    expected: 'failing',
  },
  {
    title: 'a connection under Forget',
    binding: 'removing',
    status: 'forgotten',
    turnedOffAt: null,
    expected: null,
  },
])('it picks the status of $title', (row) => {
  expect(
    pickRowAttention(
      {
        binding: row.binding,
        status: row.status,
        refresh_expires_at: null,
        turned_off_at: row.turnedOffAt,
      },
      1_795_078_800_000,
    ),
  ).toBe(row.expected);
});
