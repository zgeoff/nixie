import type { StoryPart } from './types.ts';

// An allowance raised, one turned off and one with no limit.
export const SPENDING_STORY: StoryPart = {
  feature: 'spending',
  write: async (nixie) => {
    await nixie.act('spending.set-allowance', { tool: 'web.search', period: 'day', dollars: 8.5 });
    await nixie.act('spending.set-allowance', { tool: 'images.draw', period: 'day', dollars: 0 });

    await nixie.act('spending.set-allowance', {
      tool: 'images.draw',
      period: 'month',
      dollars: null,
    });
  },
  reads: [
    { operation: 'spending.read', input: {} },
    { operation: 'spending.list-charges', input: { tool: 'web.search', period: 'month' } },
  ],
  dataKeys: ['payload.values.allowances'],
};
