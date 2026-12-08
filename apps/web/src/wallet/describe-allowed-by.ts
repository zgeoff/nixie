import type { WalletPurchase } from '../types';

// Says what let a purchase through, in a few words
export function describeAllowedBy(allowedBy: WalletPurchase['allowedBy']): string {
  if (allowedBy.kind === 'rule') {
    return `allowed by the rule ${allowedBy.rule}`;
  }

  return allowedBy.kind === 'approval' ? 'you approved it' : 'allowed by an older spending rule';
}
