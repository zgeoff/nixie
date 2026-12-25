import { expect, test } from 'bun:test';
import { pickTap } from './pick-tap.ts';

test.each([
  {
    title: 'no tap when nothing names it and it widens nothing',
    action: {
      operation: 'notebook.write',
      effects: ['notebook.write'],
      widensAccess: false,
      alwaysAsks: false,
    },
    expected: 'none',
  },
  {
    title: 'a recent tap when nothing names it and it widens access',
    action: {
      operation: 'rules.change',
      effects: ['rules.change'],
      widensAccess: true,
      alwaysAsks: false,
    },
    expected: 'recent',
  },
  {
    title: 'a recent tap when nothing names it and it always asks',
    action: {
      operation: 'vault.add-site',
      effects: ['vault.add-site'],
      widensAccess: false,
      alwaysAsks: true,
    },
    expected: 'recent',
  },
  {
    title: 'the level of its operation',
    action: { operation: 'vault.reveal', effects: [], widensAccess: false, alwaysAsks: false },
    expected: 'every-time',
  },
  {
    title: 'no tap when a name says none, though it widens access',
    action: { operation: 'devices.issue-code', effects: [], widensAccess: true, alwaysAsks: false },
    expected: 'none',
  },
  {
    title: 'the level of one of its effects',
    action: {
      operation: 'wallet.pay',
      effects: ['wallet.spend', 'vault.reveal'],
      widensAccess: false,
      alwaysAsks: false,
    },
    expected: 'every-time',
  },
  {
    title: 'the strongest level when several names fit',
    action: {
      operation: 'vault.export',
      effects: ['devices.issue-code', 'vault.reveal'],
      widensAccess: true,
      alwaysAsks: false,
    },
    expected: 'every-time',
  },
] as const)('it takes $title', (row) => {
  const tap = pickTap(
    { 'devices.issue-code': 'none', 'vault.reveal': 'every-time', 'vault.export': 'recent' },
    row.action,
  );

  expect(tap).toBe(row.expected);
});

test('it takes no tap for anything when nixie has no way to take one', () => {
  const action = {
    operation: 'rules.change',
    effects: ['rules.change'],
    widensAccess: true,
    alwaysAsks: false,
  };

  expect(pickTap('none', action)).toBe('none');
});
