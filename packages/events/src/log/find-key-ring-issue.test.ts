import { expect, test } from 'bun:test';
import { findKeyRingIssue } from './find-key-ring-issue.ts';

test.each([
  ['matched', undefined],
  ['unbound', 'bind the key ring before the first write'],
  ['mismatched', 'the key ring is not the one this log was bound to'],
] as const)('#findKeyRingIssue answers a %s key ring with %p', (kind, issue) => {
  expect(findKeyRingIssue({ kind })).toBe(issue);
});
