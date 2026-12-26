import type { AllowedBy } from '../types.ts';

// A purchase of an earlier nixie. Each amount is in millionths.
export interface ImportedPurchase {
  readonly purchaseID: string;
  readonly shortID: string;
  readonly itemID: string;

  // null for one that was forgotten there
  readonly item: string | null;

  // the old event that says so
  readonly sourceEventID: string;
  readonly actionID: string;
  readonly threadID: string | null;
  readonly purchasedAtMs: number;
  readonly amountMicros: number;
  readonly currency: string;
  readonly pageTotalMicros: number | null;
  readonly chargedMicros: number | null;
  readonly rate: { readonly dollars: string; readonly date: string } | null;
  readonly shop: string;
  readonly cardID: string;
  readonly status: 'paid' | 'unconfirmed';
  readonly allowedBy: AllowedBy;
  readonly repeats: 'monthly' | 'yearly' | null;

  // when you marked it as never charged, or null
  readonly notChargedAtMs: number | null;
  readonly cancelledAtMs: number | null;
}

export interface WalletImport {
  // who paid and marked a repeat as cancelled, and who marked one as never charged
  readonly assistantID: string;
  readonly ownerID: string;

  // The ID source of the distribution.
  readonly newID: () => string;

  // Oldest first.
  readonly purchases: readonly ImportedPurchase[];
}
