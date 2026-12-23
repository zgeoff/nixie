import type { Clock, Log } from '@heynixie/kernel';
import type { Guest, SandboxRuntime } from '@heynixie/sandbox';
import type { NewSandbox } from '../state/write-notes.ts';
import type { SandboxFailure, SandboxRow } from '../types.ts';
import type { ImageTakes } from './create-image-takes.ts';
import type { MemoryWatch } from './create-memory-watch.ts';
import type { OpenHealth } from './create-open-health.ts';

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

// What a sandbox's life asks of the runtime.
export type LifeRuntime = Omit<SandboxRuntime, 'networks'>;

export interface SandboxLife {
  readonly runtime: LifeRuntime;
  readonly memory: MemoryWatch;
  readonly images: Pick<ImageTakes, 'hasTaken'>;
  readonly health: OpenHealth;

  // Why the runtime can't hold sandboxes of the kind, or null.
  readonly findKindIssue: (kind: string) => string | null;
  readonly notes: SandboxNotes;
  readonly clock: Clock;
  readonly log: Log;
  readonly onFailure: (failure: SandboxFailure) => void;

  // Aborts when the service stops, which ends every retry it still waits on.
  readonly stopping: AbortSignal;

  // The sandboxes this process is making or using, which no clean-up touches. One process holds the
  // store, so memory is enough.
  readonly live: Set<string>;

  // The sleeps that passed their time limit, by sandbox, until each settles. One can still put its
  // sandbox to sleep, so nobody may use that sandbox before then.
  readonly lateSleeps: Map<string, Promise<void>>;
}

// A create that failed or was given up, which the runtime may still be making.
export interface LateCreate {
  readonly creating: Promise<Guest>;

  // When the runtime's time limit for the create ends, measured from the create's start.
  readonly limitEndsAtMs: number;

  // False once the create settled, as soon as it settled.
  readonly readIsPending: () => boolean;
}
