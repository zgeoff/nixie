import type { WiredTx } from '@heynixie/kernel';
import type { Guest, NetworkAccess, RuntimeSpec, SandboxLimits } from '@heynixie/sandbox';

// A sandbox a feature has open. A guest that a one-off kind made goes when it closes; a kept one
// sleeps once nobody has it open.
export interface OpenSandbox extends Guest, AsyncDisposable {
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

  // Answers what the guest sends to one port on its own loopback, such as to add a credential that the
  // guest never holds. A kind with public network has none.
  readonly answer?: (key: string | null, request: Request) => Promise<Response>;
}

export interface OneOffKind extends SandboxKind {
  // How many may be open at once; an open past it waits its turn. Left out, there is no limit.
  readonly slots?: number;
}

export interface KeptKind extends SandboxKind {
  // Brings what matters from the old disk to the new one when the image or a limit changed, and
  // throws unless the new one holds it all. The old sandbox goes only after it returns. Left out,
  // nothing in the sandbox matters, and one that nobody opens for a day goes.
  readonly carryOver?: (from: Guest, to: Guest) => Promise<void>;
}

export interface OpenOptions {
  // Ends a wait, and the sandbox's use: an abort closes it, whatever runs in it.
  readonly signal?: AbortSignal;
}

export interface OneOffSandboxes {
  readonly open: (options?: OpenOptions) => Promise<OpenSandbox>;
}

export interface KeptSandboxes {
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
    state: 'began' | 'ready' | 'leaving';
    spec: string;

    // 1 when losing its disk would lose something, so only a replacement or a remove ends it.
    matters: number;
  };
}

export interface SandboxesScope {
  readonly name: 'sandboxes';
  readonly tables: SandboxesTables;
  readonly subjects: 'sandboxes.sandbox';
}

export interface SandboxRow {
  readonly id: string;
  readonly kind: string;
  readonly key: string | null;
  readonly state: 'began' | 'ready' | 'leaving';
  readonly spec: RuntimeSpec;
  readonly matters: boolean;
}

// A failure that no caller waits on, such as a destroy the clean-up tries again.
export interface SandboxFailure {
  readonly sandboxID: string;
  readonly doing: 'destroy' | 'sleep';
  readonly error: unknown;
}
