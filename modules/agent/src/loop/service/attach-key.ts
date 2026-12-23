import type { ForgetResult, Scope, UseBinding, WiredRead, WiredTx } from '@heynixie/kernel';
import type { Step, StepEnd } from '@heynixie/threads';
import type { ModelThreadsOptions } from './types.ts';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.agent.attach');

// What a feature gave, with the scope its hooks run in.
export interface RunningThreads<S extends Scope> {
  readonly options: ModelThreadsOptions<S>;
  readonly binding: UseBinding<S>;

  // Steps a thread that waits, at once. Returns false while a step of it runs.
  readonly lookAgain: (wired: WiredTx, threadID: string) => Promise<boolean>;
}

export interface AgentPorts {
  readonly runTurns: <S extends Scope>(
    step: Step<S>,
    running: RunningThreads<S>,
  ) => Promise<StepEnd | void>;
  readonly eraseTranscript: (wired: WiredTx, threadID: string) => Promise<ForgetResult>;

  // For a thread that ended, whose requests need no sandbox again.
  readonly removeGuests: (wired: WiredTx, threadID: string) => Promise<void>;
  readonly startFresh: (wired: WiredTx, threadID: string) => Promise<void>;
  readonly probeInterrupted: (wired: WiredRead, threadID: string) => Promise<boolean>;
}

export interface Attachable {
  readonly [attachKey]: {
    readonly attach: (ports: AgentPorts) => () => void;

    // Interrupts a thread of the feature, or returns false for any other.
    readonly interrupt: (wired: WiredTx, threadID: string) => Promise<boolean>;
  };
}

export function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
