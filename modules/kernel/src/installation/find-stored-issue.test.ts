import { expect, test } from 'bun:test';
import { findStoredIssue } from './find-stored-issue.ts';

test('it finds no issue when every stored actor has its recorded ID', () => {
  const issue = findStoredIssue({
    stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
    recorded: [
      { role: 'owner', id: 'actor-owner-1' },
      { role: 'helper', id: 'actor-helper-1' },
    ],
  });

  expect(issue).toBeNull();
});

test.each([
  {
    name: 'one role is recorded with two IDs',
    facts: {
      stored: [],
      recorded: [
        { role: 'owner', id: 'actor-owner-1' },
        { role: 'owner', id: 'actor-owner-2' },
      ],
    },
    refusal: {
      kind: 'refused',
      reason: 'installation',
      detail: "the installation's record of its actors is damaged; restore the store from a backup",
    },
  },
  {
    name: 'two roles are recorded with one ID',
    facts: {
      stored: [],
      recorded: [
        { role: 'owner', id: 'actor-owner-1' },
        { role: 'helper', id: 'actor-owner-1' },
      ],
    },
    refusal: {
      kind: 'refused',
      reason: 'installation',
      detail: "the installation's record of its actors is damaged; restore the store from a backup",
    },
  },
  {
    name: 'a stored role was never recorded',
    facts: {
      stored: [{ role: 'stranger', id: 'actor-stranger-1', label: 'Stranger' }],
      recorded: [],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail:
        'the store holds an actor for the role stranger that the installation never recorded; restore the store from a backup',
    },
  },
  {
    name: 'a stored ID differs from the recorded one',
    facts: {
      stored: [{ role: 'owner', id: 'actor-owner-9', label: 'Owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail:
        'the store holds another ID for the role owner than the installation recorded; restore the store from a backup',
    },
  },
] as const)('it refuses when $name', (row) => {
  expect(findStoredIssue(row.facts)).toStrictEqual(row.refusal);
});
