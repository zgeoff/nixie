import type { WriteTransaction } from '@heynixie/log/records';

export interface PaidCallCap {
  // Starts one call's check of the cap and its count, so both use the same moment, such as one
  // local day.
  readonly openCall: () => PaidCallCapCall;
}

// The 2 steps run in the write transaction that charges the budgets, so a call passes the cap and
// the budgets or neither. The count of a call is never credited.
export interface PaidCallCapCall {
  // reads whether the cap has room, and writes nothing
  readonly checkInTransaction: (tx: WriteTransaction) => Promise<CallCapCheck>;
  readonly countInTransaction: (tx: WriteTransaction) => Promise<void>;
}

export type CallCapCheck =
  | { readonly status: 'room' }
  | { readonly status: 'capped'; readonly message: string };
