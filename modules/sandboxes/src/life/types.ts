import type { Clock } from '@heynixie/kernel';
import type { SandboxRuntime } from '@heynixie/sandbox';
import type { NewSandbox } from '../state/write-notes.ts';
import type { SandboxFailure, SandboxRow } from '../types.ts';

// The service's notes, each in a short transaction of its own.
export interface SandboxNotes {
  readonly began: (sandbox: NewSandbox) => Promise<string>;
  readonly ready: (id: string, replaces: string | null) => Promise<boolean>;
  readonly leaving: (id: string) => Promise<void>;
  readonly gone: (id: string) => Promise<void>;
  readonly readRows: () => Promise<readonly SandboxRow[]>;
  readonly readKeyRows: (kind: string, key: string) => Promise<readonly SandboxRow[]>;
}

export interface SandboxLife {
  readonly runtime: SandboxRuntime;
  readonly notes: SandboxNotes;
  readonly clock: Clock;
  readonly onFailure: (failure: SandboxFailure) => void;

  // The sandboxes this process is making or using, which no clean-up touches. One process holds the
  // store, so memory is enough.
  readonly live: Set<string>;
}
