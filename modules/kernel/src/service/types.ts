import type { z } from 'zod';
import type { MemoryProjection } from '../core-tier/types.ts';
import type { useKey } from '../feature-kit/use-key.ts';
import type { GrantCapability, Listing, ShortIDs } from '../host/types.ts';
import type { Worker } from '../host/workers/types.ts';
import type {
  ActionOrigin,
  AnyFeature,
  AnyScope,
  Clock,
  InvalidInput,
  KitBinding,
  ReadTx,
  Scope,
  WiredRead,
  WriteTx,
} from '../types.ts';

// ---------------------------------------------------------------------------------------------
// Services: core packages a distribution turns on, which a feature uses through a helper the
// service exports. The kernel knows a use only by its service key.

// The using feature's own scope, so a service runs the feature's code as that feature.
export interface UseBinding<S extends Scope = AnyScope> {
  readonly feature: string;
  readonly runPort: KitBinding<S>['runPort'];
  readonly enterRead: KitBinding<S>['enterRead'];
}

// What a service takes of each using feature's own transactions, named by picking it. The kernel
// refuses the rest as it runs, and wired is never there to pick, because it opens any port.
export interface PickedAccess {
  readonly read?: (tx: Omit<ReadTx<AnyScope>, 'wired'>) => object;
  readonly write?: (tx: Omit<WriteTx<AnyScope>, 'wired'>) => object;
}

// handlers: the service runs code that the feature wrote, such as a timer's handler, and hands it the
// feature's whole transaction.
export type ServiceAccess = 'handlers' | PickedAccess;

export interface ServiceUse<Key extends string = string, S extends Scope = AnyScope> {
  readonly service: Key;

  // Another service's use that this one runs on, such as a runner of threads under the model loop.
  // The host installs both, so a feature lists one.
  readonly runsOn?: ServiceUse<string, S>;

  // Returns the release, which the host calls when it stops.
  readonly [useKey]: { readonly bind: (binding: UseBinding<S>) => () => void };
}

export interface InstalledUse {
  readonly feature: string;
  readonly use: ServiceUse;
}

export interface UseProjection {
  readonly feature: string;
  readonly projection: MemoryProjection;
}

export interface RunningService {
  // Workers the service could not name before it knew its uses, such as one for each runner. They run
  // as the service's owner, under its name.
  readonly workers?: readonly Worker<AnyScope>[];

  // Gets the host's stop timeout, and returns each step that failed, for the stop report.
  readonly stop?: (timeoutMs: number) => Promise<readonly string[]>;
}

export interface ServiceContext {
  // Short transactions of the service's own, as its owner, for work that no action or worker makes,
  // such as noting a sandbox before the runtime makes it. Needs an owner.
  readonly read: <T>(work: (tx: ReadTx<AnyScope>) => Promise<T>) => Promise<T>;
  readonly write: <T>(work: (tx: WriteTx<AnyScope>) => Promise<T>) => Promise<T>;
  readonly clock: Clock;

  // The short ID a model reads for a subject, and back.
  readonly shortIDs: ShortIDs;

  // A capability for an installed actor, made when work starts, never in the service's start.
  readonly capability: GrantCapability;

  // An operation as a model has it, to word what became of it, or null for one that has gone.
  readonly findOperation: (name: string) => Listing | null;
}

// An action's input as it stands before the operation's own check.
export interface InputToCheck {
  readonly schema: z.ZodType;
  readonly value: unknown;
  readonly tx: { readonly wired: WiredRead; readonly action: ActionOrigin };
}

// Owner types the operations a service declares of its own, so a host offers them as it does a
// feature's.
export interface Service<Key extends string = string, Owner extends AnyFeature = AnyFeature> {
  readonly key: Key;

  // The service's own tables, events, projections and workers, built with defineFeature under the
  // service's key, with any operations of its own. The kernel installs it as an owner, as it does a feature.
  readonly owner?: Owner;

  // What the service may do in a using feature's transactions. Left out, nothing.
  readonly access?: ServiceAccess;

  // Why the service refuses these uses, or null. Runs before anything migrates.
  readonly check?: (uses: readonly InstalledUse[]) => string | null;

  // What is wrong with an input of any installed operation, such as a file over its field's limit. Asked
  // before the operation's own check, and again when an approval changes the input.
  readonly checkInput?: (input: InputToCheck) => Promise<readonly InvalidInput[]>;

  // Projections over the using features' own events, which the log replays as it opens and feeds each
  // committed change, such as a search index. Runs before start and must do no work that can fail.
  readonly inMemory?: (uses: readonly InstalledUse[]) => readonly UseProjection[];

  // Runs once at start, after every use is bound and before any worker runs.
  readonly start: (uses: readonly InstalledUse[], context: ServiceContext) => RunningService;
}
