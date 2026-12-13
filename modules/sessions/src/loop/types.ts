import type { LogRecord } from '@heynixie/log/records';
import type { GuestCommand, Sandbox } from '@heynixie/sandbox';
import type { StepInput, TasksContext } from '@heynixie/tasks/task';
import type { InputBlock, LoopGuestFrame, LoopHostFrame } from '@heynixie/wire/loop';
import type { ConversationRun, LoopHarness, SessionStep } from '../types';
import type { TurnSilence } from '../utils/build-turn-silence';

// The part of a loop step that its record writes read: a claimed step needs no guest or sandbox to
// store a request's start or its answer.
export interface StepWriter {
  readonly step: {
    readonly run: Pick<ConversationRun, 'model'> & {
      readonly context: Pick<TasksContext, 'clock' | 'log' | 'definitions'>;
    };
    readonly input: Pick<StepInput, 'lease' | 'stepKey' | 'wake' | 'taskID' | 'startSequence'>;
  };
  records: LogRecord[];
}

// One run of the loop step: its session step, whose inbox an approved call's outcome joins, its
// harness, the token of its tool run, and the thread's records it has read or written, in sequence
// order.
export interface LoopStep {
  step: SessionStep;
  readonly loop: LoopHarness;
  readonly token: string;
  readonly silence: TurnSilence;
  records: LogRecord[];
}

export type AnswerFrame = Extract<LoopGuestFrame, { type: 'answer' }>;

export type FailedFrame = Extract<LoopGuestFrame, { type: 'failed' }>;

export type ImageBlock = Extract<InputBlock, { type: 'image' }>;

// A loop harness step talks to its guest through this. The step parses each frame in `frames`
// against its schema, because the guest is untrusted. `frames` ends when the channel closes, and
// rejects when the channel breaks, which the step reads as a failure of the guest.
export interface LoopGuest {
  readonly send: (frame: LoopHostFrame) => Promise<void>;
  readonly frames: AsyncIterable<unknown>;

  // Safe to call again, and safe to abandon: the step waits a bounded time and goes on. A stop that
  // never ended leaves the guest's sandbox marked through the harness, so no guest starts in it
  // again, and the sandbox is removed in the background.
  readonly stop: () => Promise<void>;
}

// Starts the guest that the command runs, in the sandbox.
export type StartLoopGuest = (sandbox: Sandbox, command: GuestCommand) => Promise<LoopGuest>;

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
