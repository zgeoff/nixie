export interface SandboxLimits {
  readonly vcpus: number;
  readonly memoryMiB: number;

  // the guest's writable disk, which holds every file it writes
  readonly diskMiB: number;
}

export interface SandboxSpec {
  // the image's name in the runtime, which the runtime adds from a reference pinned by its digest
  readonly image: string;

  // who the sandbox belongs to, so a restarted host can find and remove what it left: 1 to 63 of
  // a-z, 0-9, '.', '_' and '-', which impd takes as a label value
  readonly owner: string;
  readonly limits: SandboxLimits;

  // whether a port on the guest's loopback reaches the host's tool target; a sandbox without one
  // has no way out at all
  readonly toolRoute: boolean;
}

// Where a sandbox's tool route lands on the host, chosen per sandbox, so a guest reaches only the
// target of its own sandbox whatever it claims.
export type ToolTarget =
  | { readonly path: string }
  | { readonly host: string; readonly port: number };

export interface SandboxRef {
  readonly id: string;
  readonly owner: string;
}

export type ToolTargetResolver = (sandbox: SandboxRef) => ToolTarget;

export interface ToolRoute {
  // the URL a guest process dials to reach the tool target
  readonly url: string;
}

export interface ExecSpec {
  readonly argv: readonly string[];

  readonly env?: Readonly<Record<string, string>>;
  readonly cwd?: string;
}

export interface RunSpec extends ExecSpec {
  readonly stdin?: Uint8Array;
}

export interface SpawnSpec extends ExecSpec {
  readonly maxMessageBytes: number;
}

export interface CollectedOutput {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly totalBytes: number;
  readonly isCut: boolean;
}

export interface ExecExit {
  readonly code: number | null;
  readonly signal: string | null;
}

export interface ExecResult extends ExecExit {
  readonly stdout: CollectedOutput;
  readonly stderr: CollectedOutput;
  readonly durationMs: number;
}

export interface StreamExit extends ExecExit {
  readonly stderr: CollectedOutput;
}

export interface ExecStream {
  readonly messages: AsyncIterable<Uint8Array<ArrayBuffer>>;
  readonly send: (message: Uint8Array) => Promise<void>;
  readonly exit: Promise<StreamExit>;

  readonly stop: () => Promise<StreamExit>;
}

export interface FileSpec {
  readonly path: string;
  readonly content: Uint8Array<ArrayBuffer>;
}

export interface ReadFilePathsOptions {
  readonly maxDepth?: number;
}

// A count is the kills since the sandbox started, which never falls. Unsupported means the guest
// holds no count, and failed means the sandbox is gone, the runtime refused, or the read timed out.
export type MemoryKillRead =
  | { readonly kind: 'count'; readonly kills: number }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'failed' };

export interface Sandbox {
  readonly id: string;
  readonly spec: SandboxSpec;
  readonly exec: (command: RunSpec, signal?: AbortSignal) => Promise<ExecResult>;
  readonly spawn: (command: SpawnSpec) => Promise<ExecStream>;
  readonly copyIn: (files: readonly FileSpec[]) => Promise<void>;
  readonly copyOut: (paths: readonly string[]) => Promise<readonly FileSpec[]>;
  readonly readFilePaths: (
    directory: string,
    options?: ReadFilePathsOptions,
  ) => Promise<readonly string[]>;
  readonly toolRoute: () => Promise<ToolRoute | null>;

  // never rejects
  readonly readMemoryKills: (signal?: AbortSignal) => Promise<MemoryKillRead>;

  // ends every process in the sandbox; safe to call twice
  readonly destroy: () => Promise<void>;
}

export interface RuntimeReport {
  readonly isReady: boolean;
  readonly reason: string | null;
}

export interface SandboxAdapter {
  readonly create: (spec: SandboxSpec) => Promise<Sandbox>;

  // removes every sandbox of the owner, such as the ones a stopped host left, and counts them
  readonly removeOwned: (owner: string) => Promise<number>;
  readonly checkRuntime: (signal?: AbortSignal) => Promise<RuntimeReport>;
}

// ---------------------------------------------------------------------------------------------
// What the sandboxes service asks of a runtime, such as impd or Docker.

// What a guest reaches. A runtime that gives public access refuses the host's own addresses itself.
export type NetworkAccess = 'none' | 'public' | { readonly hosts: readonly string[] };

export interface RuntimeSpec {
  readonly image: string;
  readonly limits: SandboxLimits;
  readonly network: NetworkAccess;
}

// A guest's commands and files, with no say over its sandbox's life.
export type Guest = Pick<
  Sandbox,
  'exec' | 'spawn' | 'copyIn' | 'copyOut' | 'readFilePaths' | 'readMemoryKills'
>;

// Answers what a guest sends to the one port on its own loopback that the runtime gives it. The runtime
// listens for it, for as long as the sandbox is awake.
export type AnswerGuest = (request: Request) => Promise<Response>;

export interface SandboxRuntime {
  // The kinds of network access it can enforce. The service refuses at start a kind that needs more.
  readonly networks: readonly ('none' | 'public' | 'hosts')[];

  // Makes an awake sandbox under the ID, which the service has already noted. A failure may leave
  // one behind, which the service then destroys by the same ID.
  readonly create: (id: string, spec: RuntimeSpec, answer: AnswerGuest | null) => Promise<Guest>;

  // Wakes the sandbox if it sleeps, or null once the runtime has it no more.
  readonly open: (
    id: string,
    spec: RuntimeSpec,
    answer: AnswerGuest | null,
  ) => Promise<Guest | null>;

  // Keeps the memory and the disk, and ends nothing. One that is gone or asleep is no error.
  readonly sleep: (id: string) => Promise<void>;

  // One that is gone is no error.
  readonly destroy: (id: string) => Promise<void>;
}
