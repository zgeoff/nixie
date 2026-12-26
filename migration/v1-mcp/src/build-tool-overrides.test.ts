import { expect, test } from 'bun:test';
import { buildToolOverrides } from './build-tool-overrides.ts';

test('it gives each correction by the full name of the tool, with each kind of place left to fill in', () => {
  const overrides = buildToolOverrides(
    {
      orchard: {
        order_trees: {
          effects: ['communicate', 'read'],
          destinations: ['to[].email', 'to[].name', 'supplier'],
          amount: 'total',
          content: ['note.text'],
          reconcile: { idempotencyKey: 'requestID' },
        },
        prune: {
          effects: ['write'],
          destinations: [],
          amount: null,
          content: null,
          reconcile: { check: 'read_log' },
        },
        read_log: {
          effects: ['fetch'],
          destinations: [],
          amount: null,
          content: [],
          reconcile: null,
        },
      },
    },
    ['orchard'],
  );

  expect(overrides).toStrictEqual({
    'orchard.order_trees': {
      changes_data: true,
      destinations: { to: null, supplier: null },
      amount: 'total',
      content: ['note'],
      repeat_key: 'requestID',
    },
    'orchard.prune': { changes_data: true, check: 'orchard.read_log' },
    'orchard.read_log': { changes_data: false, content: [] },
  });
});

test('it gives none for a server that does not come over', () => {
  const overrides = buildToolOverrides(
    {
      meadow: {
        mow: { effects: ['write'], destinations: [], amount: null, content: null, reconcile: null },
      },
    },
    ['orchard'],
  );

  expect(overrides).toBeNull();
});
