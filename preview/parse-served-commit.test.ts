import { expect, test } from 'bun:test';
import { parseServedCommit } from './parse-served-commit.ts';

test.each([
  {
    name: 'the commit of a detached checkout',
    head: '3f9c2b7a1e5d48f06a9b3c2d1e0f4a5b6c7d8e9f\n',
    commit: '3f9c2b7a1e5d48f06a9b3c2d1e0f4a5b6c7d8e9f',
  },
  { name: 'no commit of a branch', head: 'ref: refs/heads/main\n', commit: null },
  { name: 'no commit when the build had no HEAD', head: null, commit: null },
])('it reads $name', (row) => {
  expect(parseServedCommit(row.head)).toBe(row.commit);
});
