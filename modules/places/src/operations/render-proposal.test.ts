import { expect, test } from 'bun:test';
import { buildMockProposalLine } from '../test-utils/build-mock-proposal-line.ts';
import { renderProposal } from './render-proposal.ts';

test.each([
  ['one place', [buildMockProposalLine()], 'Mark a place known'],
  ['two places', [buildMockProposalLine(), buildMockProposalLine()], 'Mark 2 places known'],
])('#renderProposal says what a card with %s does', (_title, places, expected) => {
  expect(renderProposal(places).sentence).toBe(expected);
});

test('#renderProposal opens each line with the place, then gives its name and why', () => {
  const drawn = renderProposal([
    buildMockProposalLine(),
    buildMockProposalLine({ words: 'sam@garden.example', name: 'Sam', why: null }),
    buildMockProposalLine({ words: 'pay.example', why: null }),
  ]);

  expect(drawn.lines).toStrictEqual([
    'Know shop.example: You order here.',
    'Know sam@garden.example as Sam',
    'Know pay.example',
  ]);
});
