import { expect, test } from 'bun:test';
import type { ProposalChoice } from '@heynixie/proposals';
import { buildMockSharedProposal } from '@heynixie/proposals/test-utils';
import { pickCardChoices } from './pick-card-choices';

test.each([
  { title: 'a card without a body', sentence: undefined, fresh: false, always: false },
  { title: 'an old rule no longer offered', sentence: null, fresh: false, always: false },
  { title: 'a rule still offered', sentence: 'Allow reports.', fresh: false, always: true },
  {
    title: 'an action that needs a fresh tap',
    sentence: 'Allow reports.',
    fresh: true,
    always: false,
  },
])('it lists answers for $title', (row) => {
  const proposal = buildMockSharedProposal({ cause: 'no_rule', ruleHash: 'saved-hash' });
  const body = row.sentence === undefined ? null : { ruleSentence: row.sentence };
  const choices = pickCardChoices(proposal, body, row.fresh);

  const expected: ProposalChoice[] = row.always
    ? ['approve', 'always_allow', 'defer', 'decline']
    : ['approve', 'defer', 'decline'];

  expect(choices).toStrictEqual(expected);
});
