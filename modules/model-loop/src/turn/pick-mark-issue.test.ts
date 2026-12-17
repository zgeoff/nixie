import { expect, test } from 'bun:test';
import { pickMarkIssue } from './pick-mark-issue.ts';

test.each([
  { title: 'no marks', marks: [] },
  { title: 'a namespaced ID and version', marks: ['memory:k3f9@4'] },
  { title: 'a UUID and version 0', marks: ['memory:0a1b2c3d-4e5f-6789-abcd-ef0123456789@0'] },
])('it accepts $title', (row) => {
  expect(pickMarkIssue(row.marks)).toBeNull();
});

test.each([
  { title: 'a mark with no namespace', mark: 'q8zz@4' },
  { title: 'a mark with no version', mark: 'memory:q8zz' },
  { title: 'a fractional version', mark: 'memory:q8zz@1.5' },
  { title: 'words in place of an ID', mark: 'memory:buy rope@1' },
  { title: 'an ID over 64 characters', mark: `memory:${'a'.repeat(65)}@1` },
])('it refuses $title without repeating it', (row) => {
  const issue = pickMarkIssue(['memory:ok@1', row.mark]);

  expect([
    issue?.startsWith('a mark is not <namespace>:<id>@<version>'),
    issue?.includes(row.mark),
  ]).toStrictEqual([true, false]);
});
