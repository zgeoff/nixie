import { expect, test } from 'bun:test';
import { pickShownItemIssue } from './pick-shown-item-issue.ts';

test.each([
  { title: 'no shownItems', shownItems: [] },
  { title: 'a namespaced ID and version', shownItems: ['memory:k3f9@4'] },
  { title: 'a UUID and version 0', shownItems: ['memory:0a1b2c3d-4e5f-6789-abcd-ef0123456789@0'] },
])('it accepts $title', (row) => {
  expect(pickShownItemIssue(row.shownItems)).toBeNull();
});

test.each([
  { title: 'a shownItem with no namespace', shownItem: 'q8zz@4' },
  { title: 'a shownItem with no version', shownItem: 'memory:q8zz' },
  { title: 'a fractional version', shownItem: 'memory:q8zz@1.5' },
  { title: 'words in place of an ID', shownItem: 'memory:buy rope@1' },
  { title: 'an ID over 64 characters', shownItem: `memory:${'a'.repeat(65)}@1` },
])('it refuses $title without repeating it', (row) => {
  const issue = pickShownItemIssue(['memory:ok@1', row.shownItem]);

  expect([
    issue?.startsWith('a shownItem is not <namespace>:<id>@<version>'),
    issue?.includes(row.shownItem),
  ]).toStrictEqual([true, false]);
});
