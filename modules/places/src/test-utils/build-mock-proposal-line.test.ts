import { expect, test } from 'bun:test';
import { buildMockProposalLine } from './build-mock-proposal-line.ts';

test('it builds a line for a place, with what a test sets over it', () => {
  expect(buildMockProposalLine({ words: 'pay.example', name: 'Pay' })).toStrictEqual({
    words: 'pay.example',
    name: 'Pay',
    why: 'You order here.',
  });
});
