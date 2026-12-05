import type { EffectDeclaration } from '@heynixie/policy/rules';

// The effect declaration of each tool of the wallet module. wallet.read and wallet.cancel only note:
// the first reads nixie's own records, and the second marks one of them. wallet.pay spends.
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
  pay: {
    effects: ['spend'],
    destinations: [],
    requiresDestination: true,
    amount: 'charged',
    content: [],
    results: {
      status: 'owner_data',
      purchase: 'owner_data',
      merchant: 'owner_data',
      pageTotal: 'untrusted',
      charged: 'owner_data',
      cardCharge: 'owner_data',
      reason: 'owner_data',
      tab: 'owner_data',
      url: 'untrusted',
      text: 'untrusted',
      refused: 'untrusted',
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
