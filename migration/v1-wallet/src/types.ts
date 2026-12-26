// One v1 purchase, without what was bought, which v1 keeps in the sealed part of a record.
export interface V1Purchase {
  // the short ID, which v1's tools and records name
  readonly purchase: string;
  readonly actionID: string;

  // the record that holds what was bought
  readonly sequence: number;
  readonly purchasedAtMs: number;
  readonly amountMicros: number;
  readonly currency: string;
  readonly pageTotalMicros: number | null;
  readonly chargedMicros: number | null;

  // such as 1.09 on 2026-12-04
  readonly rate: { readonly dollars: string; readonly date: string } | null;
  readonly merchant: string;
  readonly status: 'not_charged' | 'paid' | 'unconfirmed';

  // a lift is an older form of a rule
  readonly allowedBy: 'approval' | 'lift' | 'rule';

  // conversation, or the ID of a task, or null when v1 kept no origin
  readonly thread: string | null;

  // the vault's entry of the card, or null when v1 holds none for it any more
  readonly entryID: string | null;
  readonly repeats: 'monthly' | 'yearly' | null;
  readonly notChargedAtMs: number | null;
  readonly cancelledAtMs: number | null;
}
