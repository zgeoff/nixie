import type { EffectDeclaration } from '@heynixie/policy/rules';

// wallet.cancel marks a purchase in the wallet. Only wallet.pay spends money.
export const walletDeclarations = {
  read: {
    effects: ['read'],
    destinations: [],
    amount: null,
    content: [],
    results: {
      cards: 'owner_data',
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
      note: 'owner_data',
      tab: 'owner_data',
      url: 'untrusted',
      text: 'untrusted',
      refused: 'untrusted',
    },
  },
  cancel: {
    effects: ['write'],
    destinations: [],
    amount: null,
    content: [],
    results: { purchase: 'owner_data', cancelledAt: 'owner_data' },
  },
} as const satisfies Readonly<Record<string, EffectDeclaration>>;
