import type { StoryPart } from './types.ts';

// An allowance raised, one lowered and one that went back to the amount of the app.
export const SPENDING_STORY: StoryPart = {
  feature: 'spending',
  write: async (nixie) => {
    await nixie.act('spending.set-allowance', { tool: 'web.search', period: 'day', dollars: 8.5 });
    await nixie.act('spending.set-allowance', { tool: 'images.draw', period: 'day', dollars: 1 });
    await nixie.act('spending.set-allowance', { tool: 'images.draw', period: 'month', dollars: 9 });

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
