import type { WiredTx } from '@heynixie/kernel';
import type {
  Guest,
  NetworkAccess,
  RuntimeSpec,
  SandboxLimits,
  SandboxRuntime,
} from '@heynixie/sandbox';

// A sandbox a feature has open. A disposable one goes when it closes; a persistent one sleeps once
// nobody has it open.
export interface OpenSandbox extends Guest, AsyncDisposable {
  // The same for each opening of one sandbox.
  readonly sandboxID: string;

  // Whether it starts from its image, with nothing from an earlier opening.
  readonly isNew: boolean;

  // Safe to call twice.
  readonly close: () => Promise<void>;
}

export interface SandboxKind {
  // One word of the feature's own, such as run.
  readonly name: string;
  readonly image: string;
  readonly limits: SandboxLimits;

  // Left out, the guest reaches nothing.
  readonly network?: NetworkAccess;

  // Answers what the guest sends to one port on its own loopback, such as to add a credential that
  // the guest never holds. It gets the persistent sandbox's key, or null for a disposable one. A
  // kind with public network has none.
  readonly answer?: (key: string | null, request: Request) => Promise<Response>;
}

export interface DisposableKind extends SandboxKind {
  // How many may be open at once, counting one whose destroy failed until a retry destroys it. Left
  // out, there is no limit.
  readonly slots?: number;

  // What an open past the slots gets: wait, the default, waits its turn, and refuse answers null at
  // once.
  readonly whenFull?: 'wait' | 'refuse';
}

// Brings what matters from the old disk to the new one when the image or a limit changed, and
// throws unless the new one holds it all. The old sandbox goes only after it returns.
export type CarryOver = (from: Guest, to: Guest) => Promise<void>;

export interface PersistentKind extends SandboxKind {
  // Null when the kind keeps nothing that matters, so a sandbox that nobody opens for a day goes.
  readonly carryOver: CarryOver | null;
}

export interface OpenOptions {
  // Ends a wait, and the sandbox's use: an abort closes it, whatever runs in it.
  readonly signal?: AbortSignal;
}

export interface DisposableSandboxes {
  readonly open: (options?: OpenOptions) => Promise<OpenSandbox>;
}

// A disposable kind that refuses when full.
export interface RefusingSandboxes {
  // Null at once when every slot is taken, with nothing made.
  readonly open: (options?: OpenOptions) => Promise<OpenSandbox | null>;
}

export interface PersistentSandboxes {
  // Finds the key's sandbox and wakes it, or makes it. Those who have it open share it.
  readonly open: (key: string, options?: OpenOptions) => Promise<OpenSandbox>;

  // Gives the key's sandbox up, with everything in it, once this transaction commits.
  readonly remove: (wired: WiredTx, key: string) => Promise<void>;
}

export interface SandboxesTables {
  readonly sandboxes_sandboxes: {
    sandbox_id: string;
    kind: string;
    key: string | null;
    state: SandboxRow['state'];
    spec: string;

    // 1 when losing its disk would lose something, so only a replacement or a remove ends it.
    matters: number;

    // 1 from its create or a wake until it sleeps, so each sleep and wake has one record.
    is_awake: number;

    // When it went to sleep, which outlasts a restart, and null while it is awake.
    slept_at_ms: number | null;
  };
}

export interface SandboxesScope {
  readonly name: 'sandboxes';
  readonly tables: SandboxesTables;
  readonly subjects: 'sandboxes.sandbox';
}

export interface SandboxRow {
  readonly id: string;

  // <owner>.<name>, such as press.run.
  readonly kind: string;
  readonly key: string | null;
  readonly state: 'began' | 'ready' | 'leaving';
  readonly spec: RuntimeSpec;
  readonly matters: boolean;
  readonly isAwake: boolean;
  readonly sleptAtMs: number | null;
}

// What the runtime failed to do, for the operator. A caller of a failed create or wake may know only
// that it has no sandbox, and nobody waits on a destroy or a sleep.
export type SandboxFailure =
  | { readonly sandboxID: string; readonly doing: 'destroy' | 'sleep'; readonly error: unknown }
  | {
      readonly sandboxID: string;
      readonly doing: 'create' | 'wake' | 'answer';

      // <owner>.<name>, such as press.run.
      readonly kind: string;
      readonly error: unknown;
    };

// A runtime whose host did not answer at start, or could not serve yet.
export interface LateRuntime {
  // Why there was no runtime at start.
  readonly reason: string;

  // Asks the host again. It rejects with the reason until the host can hold nixie's sandboxes.
  readonly connect: (signal: AbortSignal) => Promise<SandboxRuntime>;
}
