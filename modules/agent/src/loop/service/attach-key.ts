import type {
  ForgetResult,
  Scope,
  SubjectRef,
  UseBinding,
  WiredRead,
  WiredTx,
} from '@heynixie/kernel';
import type { Step, StepEnd } from '@heynixie/threads';
import type { Answered, Ask } from '../asks/types.ts';
import type { TurnState } from '../types.ts';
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

interface EndedThread {
  readonly feature: string;
  readonly threadID: string;
  readonly run: SubjectRef | null;
  readonly endsTurn?: true;
}

export interface AgentPorts {
  readonly runTurns: <S extends Scope>(
    step: Step<S>,
    running: RunningThreads<S>,
  ) => Promise<StepEnd | void>;
  readonly eraseTranscript: (
    wired: WiredTx,
    feature: string,
    threadID: string,
  ) => Promise<ForgetResult>;
  readonly runAsk: (feature: string, ask: Ask) => Promise<Answered>;

  // For a thread that ended: closes the request that was out, whose end no step will write, and gives
  // up its sandboxes. run is the run that ended with it.
  readonly closeEnded: (wired: WiredTx, ended: EndedThread) => Promise<void>;
  readonly writeDraftInterrupt: (
    wired: WiredTx,
    inboxID: string,
    post: SubjectRef,
  ) => Promise<boolean>;
  readonly startFresh: (wired: WiredTx, threadID: string) => Promise<void>;
  readonly readTurnState: (wired: WiredRead, threadID: string) => Promise<TurnState | null>;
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
