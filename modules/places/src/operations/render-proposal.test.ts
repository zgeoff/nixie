import { expect, test } from 'bun:test';
import { buildMockProposalLine } from '../test-utils/build-mock-proposal-line.ts';
import { renderProposal } from './render-proposal.ts';

test.each([
  ['one to know', [buildMockProposalLine()], 'Mark a place known'],
  ['two to know', [buildMockProposalLine(), buildMockProposalLine()], 'Mark 2 places known'],
  [
    'one to block',
    [buildMockProposalLine({ words: 'ads.example and every subdomain', level: 'blocked' })],
    'Block a place',
  ],
  [
    'two to block',
    [
      buildMockProposalLine({ words: 'ads.example and every subdomain', level: 'blocked' }),
      buildMockProposalLine({ words: 'ads.example and every subdomain', level: 'blocked' }),
    ],
    'Block 2 places',
  ],
  [
    'some of each',
    [
      buildMockProposalLine(),
      buildMockProposalLine({ words: 'ads.example and every subdomain', level: 'blocked' }),
      buildMockProposalLine({ words: 'ads.example and every subdomain', level: 'blocked' }),
    ],
    'Mark a place known and block 2',
  ],
])('#renderProposal says what a card with %s does', (_title, places, expected) => {
  expect(renderProposal(places).sentence).toBe(expected);
});

test('#renderProposal opens each line with the place, then its name and why', () => {
  const drawn = renderProposal([
    buildMockProposalLine({ name: 'The seed shop', isLift: true }),
    buildMockProposalLine({ words: 'ads.example and every subdomain', level: 'blocked' }),
  ]);

  expect({ lines: drawn.lines, lifted: drawn.lifted }).toStrictEqual({
    lines: [
      'Know shop.example (The seed shop): You order here.',
      'Block ads.example and every subdomain: You order here.',
    ],
    lifted: ['shop.example'],
  });
});
