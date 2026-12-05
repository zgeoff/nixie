import type { EffectDeclaration } from '@heynixie/policy/rules';

// The effect declaration of each tool of the wallet module. Both only note: wallet.read reads
// nixie's own records, and wallet.cancel marks one of them.
export const walletDeclarations = {
  read: {
    effects: ['note'],
    destinations: [],
    amount: null,
    content: [],
    results: {
      cards: 'owner_data',
      lifts: 'owner_data',
      purchases: 'owner_data',
      subscriptions: 'owner_data',
      next: 'owner_data',
    },
  },
  cancel: {
    effects: ['note'],
    destinations: [],
    amount: null,
    content: [],
    results: { purchase: 'owner_data', cancelledAt: 'owner_data' },
  },
} as const satisfies Readonly<Record<string, EffectDeclaration>>;
