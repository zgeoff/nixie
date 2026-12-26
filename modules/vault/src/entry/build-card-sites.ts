import type { Sites } from '@heynixie/secrets';

// A card goes only where an approved payment says, one part to a field. The scrub finds its number, and
// its code where the digits stand alone. Nothing looks for its expiry, a date that fits too many others.
export function buildCardSites(): Sites {
  return {
    approvedByAction: true,
    placement: {
      kind: 'typed',
      noun: 'card',
      parts: {
        number: { hide: 'as-text' },
        expiry: { hide: 'never' },
        code: { hide: 'as-lone-digits' },
      },
      whileTyped: 'hold-tab',
    },
  };
}
