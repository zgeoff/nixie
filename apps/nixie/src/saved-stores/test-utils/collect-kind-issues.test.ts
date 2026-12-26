import { expect, test } from 'bun:test';
import { collectKindIssues } from './collect-kind-issues.ts';

test.each([
  { name: 'a kind with a line', kinds: ['garden.planted'], unwritten: {}, issues: [] },
  {
    name: 'a kind with a reason',
    kinds: ['garden.planted', 'garden.flooded'],
    unwritten: { 'garden.flooded': 'needs a storm' },
    issues: [],
  },
  {
    name: 'a kind with neither',
    kinds: ['garden.planted', 'garden.flooded'],
    unwritten: {},
    issues: ['garden.flooded has no line in shapes.txt and no reason; write it in the story'],
  },
  {
    name: 'a kind with both',
    kinds: ['garden.planted'],
    unwritten: { 'garden.planted': 'needs a spade' },
    issues: ['garden.planted has a line in shapes.txt; remove its reason'],
  },
  {
    name: 'a reason for a kind that is gone',
    kinds: ['garden.planted'],
    unwritten: { 'garden.mown': 'needs a mower' },
    issues: ['garden.mown has a reason, and nothing names it; remove its reason'],
  },
])('it judges $name', (row) => {
  const lines = ['garden.planted clear{} payload{} references[] attachments[]'];

  expect(collectKindIssues(row.kinds, lines, row.unwritten)).toStrictEqual(row.issues);
});
