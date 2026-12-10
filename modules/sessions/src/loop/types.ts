import type { LogRecord } from '@heynixie/log/records';
import type { LoopGuestFrame, LoopHostFrame } from '@heynixie/wire/loop';
import type { LoopHarness, SessionStep } from '../types';

// One run of the loop step: its session step, whose inbox an approved call's outcome joins, its
// harness, the token of its tool run, and the thread's records it has read or written, in sequence
// order.
export interface LoopStep {
  step: SessionStep;
  readonly loop: LoopHarness;
  readonly token: string;
  records: LogRecord[];
}

export type AnswerFrame = Extract<LoopGuestFrame, { type: 'answer' }>;

export type FailedFrame = Extract<LoopGuestFrame, { type: 'failed' }>;

// A loop harness step talks to its guest through this. The step parses each frame in `frames`
// against its schema, because the guest is untrusted, and `frames` ends when the channel closes.
export interface LoopGuest {
  readonly send: (frame: LoopHostFrame) => Promise<void>;
  readonly frames: AsyncIterable<unknown>;

  // Safe to call again, and safe to abandon: the step waits a bounded time and goes on, so the code
  // that started the guest removes its sandbox when the stop never ends.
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
