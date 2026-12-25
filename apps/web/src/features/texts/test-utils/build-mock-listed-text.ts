import type { ListedText } from '../types.ts';

// A text that arrived, as texts.list answers it.
export function buildMockListedText(overrides: Partial<ListedText> = {}): ListedText {
  return {
    textID: 'text-1',
    from: '+15550100001',
    body: 'The garden gate is open',
    atMs: 1_800_000_000_000,
    ...overrides,
  };
}
