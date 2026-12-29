import type { Impact } from '@heynixie/kernel';

export const PURCHASE_SUBJECT_TYPE = 'wallet.purchase';
export const ITEM_SUBJECT_TYPE = 'wallet.item';
export const RATES_SUBJECT_TYPE = 'wallet.rates';

export const PURCHASE_KINDS = {
  started: 'wallet.payment-started',
  purchased: 'wallet.purchased',
  cancelled: 'wallet.cancelled',
  paid: 'wallet.marked-paid',
  notCharged: 'wallet.not-charged',
} as const;

export const ITEM_KINDS = { kept: 'wallet.item-kept' } as const;
export const RATES_KINDS = { read: 'wallet.rates-read' } as const;

// The currency that rules, cards and totals count in.
export const HOME_CURRENCY = 'USD';
export const MICROS = 1_000_000;

export const READS_WALLET: Impact = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

// Wallet has no undo for marking a purchase or forgetting its item.
export const MARKS_WALLET: Impact = { ...READS_WALLET, changesData: true, undoable: false };
