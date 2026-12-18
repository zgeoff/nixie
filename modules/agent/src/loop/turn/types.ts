import type { Files, ThreadFiles } from '@heynixie/files';
import type { JsonObject, WorkerContext } from '@heynixie/kernel';
import type {
  ContextAct,
  ContextSource,
  Thread,
  ToolSurface,
  ToolSurfaceFor,
} from '../../types.ts';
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

  // What a context source acts through for one thread.
  readonly contextActFor: (thread: Thread) => ContextAct;
  readonly onUpdate: WriteUpdate;
  readonly settings: LoopSettings;

  // The tools for one use, on a thread that acts under a key, so a use that a crash cut is found
  // again and never runs twice. Left out, a use a crash cut ends as unknown.
  readonly toolsFor?: (useKey: string) => ToolSurface;
  readonly zone: string;
  readonly ownerName: string;

  // How long nixie keeps what a tool returned. Left out, for good.
  readonly resultsKeptMs?: number;

  // The files a thread may open. Left out, no message or result shows the model any.
  readonly files?: ThreadFiles;

  // Where copies of model requests are kept, or left out when nixie keeps none.
  readonly copies?: Files;

  // The abort of each thread's running request, so an interrupt can cut it.
  readonly active: Map<string, AbortController>;
}

export type WorkContext = WorkerContext<LoopScope>;

// The runtime as one step sees it: the thread's model, when it has one, and its context window in
// the settings.
export interface StepRuntime extends LoopRuntime {
  readonly model: LoopModel | null;
}

// One step's view: the work's context, the loop's ports, the thread with its tools, and its
// records as the step read them.

export interface StepRun {
  readonly ctx: WorkContext;
  readonly runtime: StepRuntime;
  readonly thread: Thread;
  readonly surface: ToolSurface;
  readonly records: readonly LoopRecord[];
}

// continue: run the next step now. wait: end the work until a commit or the thread's next due time.
// recheck: end the work and look again after the back-off, since neither may come.
export type Moved = 'continue' | 'wait' | 'recheck';
