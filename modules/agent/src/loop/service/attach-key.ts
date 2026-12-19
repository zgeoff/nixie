import type { Scope, UseBinding, WiredTx } from '@heynixie/kernel';
import type { Step } from '@heynixie/threads';
import type { ModelThreadsOptions } from './types.ts';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.agent.attach');

// What a feature gave, with the scope they run in.
export interface RunningThreads<S extends Scope> {
  readonly options: ModelThreadsOptions<S>;
  readonly binding: UseBinding<S>;
}

export interface AgentPorts {
  readonly runTurns: <S extends Scope>(
    step: Step<S>,
    runs: RunningThreads<S>,
  ) => Promise<{ readonly nextAtMs: number } | undefined>;
  readonly eraseTranscript: (wired: WiredTx, threadID: string) => Promise<void>;
  readonly startFresh: (wired: WiredTx, threadID: string) => Promise<void>;
}

export interface Attachable {
  readonly [attachKey]: {
    readonly attach: (ports: AgentPorts) => () => void;

    // The threads service's own interrupt, which any model's thread answers to.
    readonly interrupt: (wired: WiredTx, threadID: string) => Promise<void>;
  };
}

export function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
