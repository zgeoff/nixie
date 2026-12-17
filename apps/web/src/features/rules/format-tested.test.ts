import { expect, test } from 'bun:test';
import { formatTested } from './format-tested.ts';

test.each([
  [
    'an action a rule in force allows',
    {
      kind: 'allow',
      text: 'the ferns may be watered',
      credits: [{ rule: 'u3', version: 2, isDraft: false }],
    },
    'Allowed: the ferns may be watered. Decided by water the ferns (version 2).',
  ],
  [
    'an action the draft refuses',
    {
      kind: 'deny',
      text: 'no pruning in spring',
      credits: [{ rule: 'draft', version: 1, isDraft: true }],
    },
    'Refused: no pruning in spring. Decided by your draft (version 1).',
  ],
  [
    'an action no rule allows',
    { kind: 'ask', text: 'no rule allows garden.prune', credits: [] },
    'Asks you first: no rule allows garden.prune.',
  ],
  [
    'a credit for a rule the page has no name for',
    { kind: 'allow', text: '', credits: [{ rule: 'u9', version: 1, isDraft: false }] },
    'Allowed. Decided by rule u9 (version 1).',
  ],
] as const)('it describes %s', (_case, tested, expected) => {
  expect(formatTested(tested, new Map([['u3', 'water the ferns']]))).toBe(expected);
});
