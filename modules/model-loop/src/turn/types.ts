import type { ContextSource, Thread, ToolSurface, ToolSurfaceFor } from '@heynixie/agent';
import type { JsonObject, WorkerPassContext } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import type { LoopModel, LoopScope, LoopSettings, ModelFor, WriteUpdate } from '../types.ts';

export type Opened =
  | { readonly kind: 'present'; readonly payload: JsonObject }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

export type OpenedPayloads = ReadonlyMap<string, Opened>;

export interface LoopRuntime {
  readonly modelFor: ModelFor;
  readonly tools: ToolSurfaceFor;
  readonly system: string;
  readonly context: readonly ContextSource[];
  readonly onUpdate: WriteUpdate;
  readonly settings: LoopSettings;
  readonly timeZone: string;
  readonly ownerName: string;

  // The abort of each thread's running request, so an interrupt can cut it.
  readonly active: Map<string, AbortController>;
}

export type PassContext = WorkerPassContext<LoopScope>;

// The runtime as one step sees it: the thread's model, when it has one, and its context window in
// the settings.
export interface StepRuntime extends LoopRuntime {
  readonly model: LoopModel | null;
}

// One step's view: the pass's context, the loop's ports, the thread with its tools, and its
// records as the step read them.

export interface StepRun {
  readonly ctx: PassContext;
  readonly runtime: StepRuntime;
  readonly thread: Thread;
  readonly surface: ToolSurface;
  readonly records: readonly LoopRecord[];
}

// continue: run the next step now. wait: end the pass, for a new message, a retry or a stop.
export type Moved = 'continue' | 'wait';
