import type { JsonObject, WorkContext } from '@heynixie/core';
import type { LoopRecord } from '../state/types.ts';
import type {
  Dispatch,
  GateCall,
  LoopSettings,
  ModelProvider,
  ReadContext,
  ReadHold,
  Thread,
  ToolSpec,
  WriteUpdate,
} from '../types.ts';

export type Opened =
  | { readonly kind: 'present'; readonly payload: JsonObject }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

export type OpenedPayloads = ReadonlyMap<string, Opened>;

export interface LoopRuntime {
  readonly provider: ModelProvider;
  readonly dispatch: Dispatch;
  readonly system: string;
  readonly tools: readonly ToolSpec[];
  readonly context: readonly ReadContext[];
  readonly gate: GateCall | null;
  readonly onUpdate: WriteUpdate;
  readonly settings: LoopSettings;
  readonly readHold: ReadHold | null;

  // The abort of each thread's running request, so an interrupt can cut it.
  readonly active: Map<string, AbortController>;
}

// One step's view: the pass's context, the loop's ports, the thread, and its records as the step
// read them.
export interface StepRun {
  readonly ctx: WorkContext;
  readonly runtime: LoopRuntime;
  readonly thread: Thread;
  readonly records: readonly LoopRecord[];
}

// continue: run the next step now. wait: end the pass, for a new message, a retry or a stop.
export type Moved = 'continue' | 'wait';
