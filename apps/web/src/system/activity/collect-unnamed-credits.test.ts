import { expect, test } from 'bun:test';
import { collectUnnamedCredits } from './collect-unnamed-credits.ts';

test.each([
  {
    name: 'nothing when the reason names every rule',
    reason: 'the rule allow-beds allows garden.water; the rule allow-reads allows garden.water',
    credits: ['the rule “allow-beds”', 'the rule “allow-reads”'],
    unnamed: [],
  },
  {
    name: 'nothing when the reason names a rule that has quotes in its name',
    reason: 'the rule say “hi” allows garden.water',
    credits: ['the rule “say “hi””'],
    unnamed: [],
  },
  {
    name: 'a rule that the reason leaves out',
    reason: 'the rule allow-beds allows garden.water',
    credits: ['the rule “allow-beds”', 'the rule “spring”'],
    unnamed: ['the rule “spring”'],
  },
  {
    name: 'a rule when the reason names only a longer one',
    reason: 'the rule allow-beds-late allows garden.water',
    credits: ['the rule “allow-beds”'],
    unnamed: ['the rule “allow-beds”'],
  },
  {
    name: 'a rule when the reason names only one that goes on after a dot',
    reason: 'the rule allow.beds allows garden.water',
    credits: ['the rule “allow”'],
    unnamed: ['the rule “allow”'],
  },
  {
    name: 'every credit when there is no reason',
    reason: '',
    credits: ['the rule “allow-beds”'],
    unnamed: ['the rule “allow-beds”'],
  },
])('it gives $name', (row) => {
  expect(collectUnnamedCredits(row.reason, row.credits)).toStrictEqual(row.unnamed);
});
