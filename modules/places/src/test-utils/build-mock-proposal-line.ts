import type { ProposalLine } from '../operations/render-proposal.ts';

export function buildMockProposalLine(overrides: Partial<ProposalLine> = {}): ProposalLine {
  return {
    words: 'shop.example',
    level: 'known',
    name: null,
    why: 'You order here.',
    isLift: false,
    ...overrides,
  };
}
