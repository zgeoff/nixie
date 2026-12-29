import type { z } from 'zod';
import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { MemoryProjection, SubjectRef } from '../core-tier/types.ts';
import type { serviceUseMark } from '../feature-kit/service-use-mark.ts';
import type { ContactPlace } from '../places/types.ts';
import type { AskedAction } from '../reach/read-done-action.ts';
import type {
  ActionOrigin,
  AnyScope,
  Clock,
  Effect,
  Feature,
  InvalidInput,
  KitBinding,
  Listing,
  Log,
  Policy,
  ReadTx,
  Scope,
  ShortIDs,
  UntypedCapability,
  WiredRead,
  WorkNetwork,
  WorkNetworkOptions,
  Worker,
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
interface PickedAccess {
  readonly read?: (tx: Omit<ReadTx<AnyScope>, 'wired'>) => object;
  readonly write?: (tx: Omit<WriteTx<AnyScope>, 'wired'>) => object;
}

// feature-code: the service runs code that the feature wrote, such as a timer's handler, and hands
// it the feature's whole transaction. The kernel can't tell who wrote a function, so a reviewer
// checks each service that says it.
export type ServiceAccess = 'feature-code' | PickedAccess;

export interface ServiceUse<Key extends string = string, S extends Scope = AnyScope> {
  readonly service: Key;

  // Another service's use that this one runs on. The host installs both, so a feature lists one.
  readonly runsOn?: ServiceUse<string, S>;

  // Returns the release, which the host calls when it stops.
  readonly [serviceUseMark]: { readonly bind: (binding: UseBinding<S>) => () => void };
}

export interface InstalledUse {
  readonly feature: string;
  readonly use: ServiceUse;
}

// A projection that lives in memory over one using feature's own events.
interface UseProjection {
  readonly feature: string;
  readonly projection: MemoryProjection;
}

export interface RunningService {
  // Workers the service could not name before it knew its uses. They run as the service's owner,
  // under its name.
  readonly workers?: readonly Worker<AnyScope>[];

  // The names its requests with no action go by, such as calls.step, each a feature's or its own. A
  // rule can name one, and openNetwork takes no other.
  readonly works?: readonly Effect[];

  // Start waits for it before any worker runs and before any action is taken, such as for values
  // the service loads after it starts. A rejection fails the start.
  readonly ready?: Promise<void>;

  // Start calls it on a store restored from a copy, once nixie is held and before anything the copy cut
  // is settled or goes on, such as to note what that was. A start cut in between calls it again.
  readonly onRestored?: () => Promise<void>;

  // Gets the host's stop timeout, and returns each step that failed, for the stop report.
  readonly stop?: (timeoutMs: number) => Promise<readonly string[]>;
}

export interface ServiceContext {
  // Short transactions of the service's own, as its owner, for work that no action or worker
  // makes, such as noting a sandbox before the runtime makes it.
  readonly read: <T>(work: (tx: ReadTx<AnyScope>) => Promise<T>) => Promise<T>;
  readonly write: <T>(work: (tx: WriteTx<AnyScope>) => Promise<T>) => Promise<T>;
  readonly clock: Clock;

  // A new random ID, as a transaction's newID gives, for work outside any.
  readonly newID: () => string;

  // Writes a line for the person who runs nixie, as a worker's log does.
  readonly log: Log;

  // Throws until every service has started, so call it from a worker's round and never in start.
  readonly capability: GrantCapability;

  // Opens a network for work with no action, in the name of the feature it is for. The rules judge
  // each place alone. Call it from work, and never in start.
  readonly openNetwork: (asked: WorkNetworkOptions) => Promise<WorkNetwork>;

  // The places that a finished action of the feature could contact, for work that goes on from it,
  // such as a view of what it opened. Null for an action of another feature, one that didn't end as
  // done, one that was forgotten and any while a restored copy is held.
  readonly readDoneContacts: (
    asked: AskedAction,
  ) => Promise<readonly ContactPlace[] | 'any' | null>;

  // The short ID a model reads for a subject, and back.
  readonly shortIDs: ShortIDs;

  // An operation as a model has it, to word what became of it, or null for one that has gone.
  readonly findListing: (name: string) => Listing | null;
}

// An action's input as it stands before the operation's own check.
interface InputToCheck {
  readonly schema: z.ZodType;

  // As the caller sent it, which decides the branch of a choice that the parser takes, and as the
  // parser gave it, with each default and transform.
  readonly sent: unknown;
  readonly value: unknown;
  readonly tx: { readonly wired: WiredRead; readonly action: ActionOrigin };
}

// Owner types the operations a service declares of its own, so a host offers them as it does a
// feature's.
export interface Service<Key extends string = string, Owner extends Feature = Feature> {
  readonly key: Key;

  // The service's own tables, events, projections and workers, built with defineFeature under the
  // service's key. The kernel installs it as it does a feature.
  readonly owner?: Owner;

  // What the service may do in a using feature's transactions. Left out, nothing.
  readonly access?: ServiceAccess;

  // Why the service refuses these uses, or null. Runs before anything migrates.
  readonly check?: (uses: readonly InstalledUse[]) => string | null;

  // The names beside operations that these uses install, each with a row in the capabilities
  // table as an operation has. Start refuses a table that leaves one out, or names one nothing
  // installs.
  readonly listRowNames?: (uses: readonly InstalledUse[]) => readonly string[];

  // What is wrong with an input of any installed operation. Asked before the operation's own
  // check.
  readonly checkInput?: (input: InputToCheck) => Promise<readonly InvalidInput[]>;

  // The file store lists only the private files that belong to this item.
  readonly readPrivateFiles?: (
    wired: WiredRead,
    item: SubjectRef,
  ) => Promise<readonly SubjectRef[]>;

  // Puts the service's own check in front of the distribution's policy, such as whether the device
  // that asks is still signed in. The host applies it, so turning the service on turns the check on.
  // The guard of the first service in the plan is asked first.
  readonly guard?: (policy: Policy) => Policy;

  // Projections over the using features' own events, which the log replays as it opens and feeds
  // each committed change. Runs before start and must do no work that can fail.
  readonly inMemory?: (uses: readonly InstalledUse[]) => readonly UseProjection[];

  // Runs once at start, after every use is bound and before any worker runs.
  readonly start: (uses: readonly InstalledUse[], context: ServiceContext) => RunningService;
}

// Grants an installed actor a capability by its ID.
export type GrantCapability = (
  actorID: string,
  reach: readonly string[],
  cause: readonly SubjectRef[],
  options?: GrantOptions,
) => UntypedCapability;

export interface GrantOptions {
  readonly onlyOperations?: readonly string[];
  readonly onlyUses?: readonly UseLimit[];

  // The stretch of work, which the cause names too.
  readonly run?: SubjectRef | null;
}

export type NamedUses<S extends Scope> = Readonly<Record<string, ServiceUse<string, S>>>;

// What a service's owner declares. A service typed loosely names none, so it can't make every name
// fit.
export type OwnOperationsOf<One> =
  One extends Service<string, infer Owner>
    ? string extends keyof Owner['operations']
      ? never
      : Owner['operations']
    : never;
