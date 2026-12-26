import { expect, test } from 'bun:test';
import { findRecordsUseIssue } from './find-records-use-issue.ts';

test.each([
  { name: 'takes its own kinds', kinds: ['shed.used'], issue: null },
  {
    name: "refuses another feature's kind",
    kinds: ['shed.used', 'garden.planted'],
    issue: "shed.run lists garden.planted in recordsUse; name only shed's own event kinds there",
  },
])('it $name', (row) => {
  expect(findRecordsUseIssue('shed', 'shed.run', row.kinds)).toStrictEqual(row.issue);
});
