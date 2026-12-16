import type {
  Actor,
  App,
  Caller,
  Client,
  Clock,
  Closable,
  Evaluate,
  Feature,
  Life,
  Limits,
  Policy,
} from '@heynixie/core';

// An adapter that holds a connection. A value that is open from the start, such as an opened
// store, has no open of its own.
export interface Resource extends Closable {
  open?: (signal: AbortSignal) => Promise<void> | void;
}

export interface AttachContext {
  // a caller limited to the worker's grant
  forActor: (actor: Actor) => Caller<unknown>;

  // runs work that a stop refuses, cancels and waits for
  admit: Life['run'];
}

// Takes work from outside, such as incoming calls, once every resource is open. Closing the
// returned value stops taking work and waits for what it took.
export interface Worker {
  name: string;
  grant: readonly string[];
  attach: (ctx: AttachContext, signal: AbortSignal) => Closable | Promise<Closable>;
}

// A feature with the adapters it holds open and the workers it attaches.
export type Leaf = Feature & {
  readonly resources?: readonly Resource[];
  readonly workers?: readonly Worker[];
};

// A read-only record of the leaves under it and the author's own typed handles. Exports never
// change which operations assembly registers.
export interface Bundle<X extends object = object, L extends Leaf = Leaf> {
  readonly features: readonly L[];
  readonly exports: X;
}

export type Part = Leaf | Bundle;

export type LeafOf<P> = P extends Bundle<object, infer L> ? L : P;

export interface PlanOptions<Ps extends readonly Part[]> {
  // opened before every other resource and closed after them
  store: Resource;
  policy: Policy;
  features: Ps;
  clock?: Clock;
  evaluate?: Evaluate | undefined;
  limits?: Partial<Limits>;
}

// Everything a start needs, built from inert values. Making a plan opens and runs nothing.
export interface Plan<L extends Leaf = Leaf> {
  readonly store: Resource;
  readonly policy: Policy;
  readonly features: readonly L[];
  readonly resources: readonly Resource[];
  readonly workers: readonly Worker[];
  readonly clock?: Clock;
  readonly evaluate?: Evaluate | undefined;
  readonly limits?: Partial<Limits>;
}

export type PlannedApp<L extends Leaf> = App<Client<readonly L[]>>;
