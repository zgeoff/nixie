export interface SandboxLimits {
  readonly vcpus: number;
  readonly memoryMiB: number;

  // the guest's writable disk, which holds every file it writes
  readonly diskMiB: number;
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
  readonly signal?: AbortSignal;
}

// A count is the kills since the sandbox started, which never falls. Unsupported means the guest
// holds no count, and failed means the sandbox is gone, the runtime refused, or the read timed out.
export type MemoryKillRead =
  | { readonly kind: 'count'; readonly kills: number }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'failed' };

// What a guest reaches. A runtime gives no guest a network of its own: one with public access reaches
// its forwards and nothing else, and each leads to a proxy on the host.
export type NetworkAccess = 'none' | 'public' | { readonly hosts: readonly string[] };

export interface RuntimeSpec {
  // the image's name in the runtime
  readonly image: string;
  readonly limits: SandboxLimits;
  readonly network: NetworkAccess;
}

// A guest's commands and files, with no say over its sandbox's life. A signal ends the call and what
// it runs in the guest.
export interface Guest {
  readonly exec: (command: RunSpec, signal?: AbortSignal) => Promise<ExecResult>;
  readonly spawn: (command: SpawnSpec) => Promise<ExecStream>;
  readonly copyIn: (files: readonly FileSpec[], signal?: AbortSignal) => Promise<void>;
  readonly copyOut: (
    paths: readonly string[],
    signal?: AbortSignal,
  ) => Promise<readonly FileSpec[]>;
  readonly readFilePaths: (
    directory: string,
    options?: ReadFilePathsOptions,
  ) => Promise<readonly string[]>;

  // never rejects
  readonly readMemoryKills: (signal?: AbortSignal) => Promise<MemoryKillRead>;
}

// Answers what a guest sends to the one port on its own loopback that the runtime gives it. The
// runtime listens for it for as long as the sandbox is awake.
export type AnswerGuest = (request: Request) => Promise<Response>;

// A port on the guest's loopback, and the port on the host's loopback that each connection to it
// reaches, for as long as the sandbox is awake.
export interface HostForward {
  readonly guestPort: number;
  readonly hostPort: number;
}

// What the sandboxes service asks of a runtime, such as impd or Docker. A runtime holds no
// credential: what a guest needs from outside comes through its answer. Any call that can't reach the
// host rejects with a HostSilentError.
export interface SandboxRuntime {
  // The kinds of network access it can enforce. The service refuses at start a kind that needs more.
  readonly networks: readonly ('none' | 'public' | 'hosts')[];

  // Makes an awake sandbox under the ID, which the service has already noted. A failure may leave
  // one behind, which the service then destroys by the same ID.
  readonly create: (
    id: string,
    spec: RuntimeSpec,
    answer: AnswerGuest | null,
    forwards?: readonly HostForward[],
  ) => Promise<Guest>;

  // Wakes the sandbox if it sleeps, or null once the runtime has it no more.
  readonly open: (
    id: string,
    spec: RuntimeSpec,
    answer: AnswerGuest | null,
    forwards?: readonly HostForward[],
  ) => Promise<Guest | null>;

  // Keeps the disk, and stops the answer's port and the forwards. One that is gone or asleep is no error.
  readonly sleep: (id: string) => Promise<void>;

  // One that is gone is no error. It never waits behind another call for the same sandbox, such as a
  // wake that hangs.
  readonly destroy: (id: string) => Promise<void>;

  // Settles when the host answers. It touches no sandbox.
  readonly ping: (signal: AbortSignal) => Promise<void>;

  // Settles once the host holds the image, which it may have to pull first.
  readonly takeImage: (image: string, signal: AbortSignal) => Promise<void>;
}
