import { expect, test } from 'bun:test';
import type { SearchOwner } from '../types.ts';
import { findDeclarationIssue } from './find-declaration-issue.ts';

test('it finds no issue in owners that each declare their own kinds once', () => {
  expect(
    findDeclarationIssue([
      {
        owner: 'garden',
        declarations: [{ kind: 'garden.planted', keywords: () => 'words', vectors: () => 'words' }],
      },
      { owner: 'shed', declarations: [{ kind: 'shed.stored', keywords: () => 'words' }] },
    ]),
  ).toBeUndefined();
});

test('it finds no issue in an owner that indexes one kind twice under two names', () => {
  expect(
    findDeclarationIssue([
      { owner: 'garden', declarations: [{ kind: 'garden.planted', keywords: () => 'words' }] },
      {
        owner: 'garden',
        name: 'labels',
        declarations: [{ kind: 'garden.planted', keywords: () => ['a label', 'another'] }],
      },
    ]),
  ).toBeUndefined();
});

test.each([
  [
    "another owner's kind",
    [{ owner: 'garden', declarations: [{ kind: 'shed.stored', keywords: () => 'words' }] }],
    'garden declares shed.stored, which is not its own kind; declare only kinds named garden.<name>',
  ],
  [
    'a kind declared twice',
    [
      {
        owner: 'garden',
        declarations: [
          { kind: 'garden.planted', keywords: () => 'words' },
          { kind: 'garden.planted', vectors: () => 'words' },
        ],
      },
    ],
    'garden.planted is declared twice; declare each kind once',
  ],
  [
    'an owner listed twice',
    [
      { owner: 'garden', declarations: [] },
      { owner: 'garden', declarations: [] },
    ],
    'garden is listed twice; list each owner once with all its declarations, or give each index a name',
  ],
  [
    'an owner that names two indexes alike',
    [
      { owner: 'garden', name: 'labels', declarations: [] },
      { owner: 'garden', name: 'labels', declarations: [] },
    ],
    'garden names two indexes labels; give each index its own name',
  ],
  [
    'a kind that gives no text',
    [{ owner: 'garden', declarations: [{ kind: 'garden.planted' }] }],
    'garden.planted gives no text; give it keywords, vectors or both',
  ],
] satisfies readonly [string, readonly SearchOwner[], string][])(
  'it refuses %s',
  (_, owners, issue) => {
    expect(findDeclarationIssue(owners)).toBe(issue);
  },
);
