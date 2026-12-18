import type { ContextBlock, ContextQuery, GateDecision, GateQuery } from '@heynixie/agent';
import type { Scope, UseBinding, WiredRead, WiredTx } from '@heynixie/kernel';
import type { Step } from '@heynixie/threads';
import type { ThreadHooks } from './types.ts';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.agent.attach');

// A feature's hooks, with the scope they run in.
export interface RunningThreads<S extends Scope> {
  readonly hooks: ThreadHooks<S>;
  readonly binding: UseBinding<S>;
}

export interface AgentPorts {
  readonly runTurns: <S extends Scope>(
    step: Step<S>,
    runs: RunningThreads<S>,
  ) => Promise<{ readonly nextAtMs: number } | undefined>;
  readonly eraseTranscript: (wired: WiredTx, threadID: string) => Promise<void>;
  readonly readIdleSinceMs: (wired: WiredRead, threadID: string) => Promise<number | null>;
  readonly read: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;
}

export interface Attachable {
  readonly [attachKey]: {
    readonly attach: (ports: AgentPorts) => () => void;
    readonly context?: (
      query: ContextQuery,
      signal: AbortSignal,
    ) => Promise<readonly ContextBlock[]>;
    readonly gate?: (query: GateQuery, signal: AbortSignal) => Promise<GateDecision>;
  };
}

export function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
