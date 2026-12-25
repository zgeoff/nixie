import type { ShownModel } from '../types.ts';

// A model that the shipped list has, and that the user changed nothing of.
export function buildMockModel(overrides: Partial<ShownModel> = {}): ShownModel {
  return {
    id: 'pear-1',
    name: 'Pear 1',
    contextWindow: 100_000,
    efforts: ['medium', 'high'],
    prices: { input: 2, output: 10 },
    canPinUpstream: false,
    canLoadTools: false,
    isYours: false,
    isListed: true,
    ...overrides,
  };
}
