import { expect, test } from 'bun:test';
import { buildMockProposalLine } from './build-mock-proposal-line.ts';

test('it builds a place to know, with what a test sets over it', () => {
  expect(buildMockProposalLine({ words: 'ads.example', level: 'blocked' })).toStrictEqual({
    words: 'ads.example',
    level: 'blocked',
    name: null,
    why: 'You order here.',
    isLift: false,
  });
});
