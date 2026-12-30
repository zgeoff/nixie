import { expect, test } from 'bun:test';
import { collectMemberFaults } from './collect-member-faults.ts';

test('it finds no fault in a member that product code sets and reads', () => {
  expect(
    collectMemberFaults(['@yard/shed Bed.rows'], {
      read: new Set(['rows']),
      set: new Set(['rows']),
    }),
  ).toStrictEqual([]);
});

test('it refuses a member that no product code reads', () => {
  expect(
    collectMemberFaults(['@yard/shed Bed.rows'], { read: new Set(), set: new Set(['rows']) }),
  ).toStrictEqual([
    "@yard/shed Bed.rows is a member that no product code reads. Remove it, and add it in the change that first reads it. A use in a test doesn't count, and neither does code that only passes it on",
  ]);
});

test('it refuses a member that no product code sets', () => {
  expect(
    collectMemberFaults(['@yard/shed Bed.rows'], { read: new Set(['rows']), set: new Set() }),
  ).toStrictEqual([
    "@yard/shed Bed.rows is a member that no product code sets, so whatever reads it never finds a value. Remove it, and what reads it. A use in a test doesn't count, and neither does code that only passes it on",
  ]);
});

test.each([
  { title: 'a name with no member', name: '@yard/shed Bed' },
  { title: 'a table', name: '@yard/shed ShedTables.shed_beds' },
  { title: 'an operation', name: "@yard/shed ShedOperations['shed.dig']" },
  { title: 'a member of a test helper', name: '@yard/shed/test-utils TestShed.rows' },
  { title: 'a member that the browser reads', name: '@yard/shed Passkey.rpId' },
])('it leaves out $title', (row) => {
  expect(collectMemberFaults([row.name], { read: new Set(), set: new Set() })).toStrictEqual([]);
});
