import type { LoopGuestFrame, LoopHostFrame } from '@heynixie/wire/loop';

// A loop harness step talks to its guest through this. Each frame in `frames` has passed its
// schema, and `frames` ends when the guest's channel closes.
export interface LoopGuest {
  readonly send: (frame: LoopHostFrame) => Promise<void>;
  readonly frames: AsyncIterable<LoopGuestFrame>;
  readonly stop: () => Promise<void>;
}

export type StartLoopGuest = () => Promise<LoopGuest>;

export interface CallState {
  readonly callKey: string;

  // the sequence of its tool_called record, or null when the call has none
  readonly intent: number | null;

  // the sequence of its tool_result record, or null when the call has none
  readonly result: number | null;
}

// What a step must do next, read from the thread's records since the last step commit.
// `openRequest` is a model.request_started that no model.message and no model.request_ended names.
export type StepState =
  | { readonly kind: 'open_round'; readonly message: number; readonly calls: readonly CallState[] }
  | { readonly kind: 'needs_commit'; readonly message: number }
  | { readonly kind: 'needs_request'; readonly openRequest: number | null };
