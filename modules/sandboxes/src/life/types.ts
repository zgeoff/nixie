import type { Clock } from '@heynixie/kernel';
import type { SandboxRuntime } from '@heynixie/sandbox';
import type { NewSandbox } from '../state/write-notes.ts';
import type { SandboxFailure, SandboxRow } from '../types.ts';

// The service's notes, each in a short transaction of its own.
interface SandboxNotes {
  // Marks the sandbox live before its note commits, so no clean-up takes it between the two.
  readonly began: (sandbox: NewSandbox) => Promise<string>;
  readonly ready: (id: string, replaces: string | null) => Promise<boolean>;
  readonly slept: (id: string) => Promise<void>;
  readonly woken: (id: string) => Promise<void>;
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

  // Aborts when the service stops, which ends every retry it still waits on.
  readonly stopping: AbortSignal;

  // The sandboxes this process is making or using, which no clean-up touches. One process holds the
  // store, so memory is enough.
  readonly live: Set<string>;
}
