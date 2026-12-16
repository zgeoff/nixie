import type { z } from 'zod';

export interface Actor {
  id: string;
  role: string;
}

export interface OperationContext {
  // the step ID; it stays the same from hold to approval, so a handler can use it as an idempotency key
  attempt: string;
  runId: string;
  actor: Actor;
  signal: AbortSignal;
}

export interface Operation<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  help: string;
  example: z.input<I>;
  input: I;
  output: O;
  run: (input: z.output<I>, ctx: OperationContext) => Promise<z.input<O>> | z.input<O>;
  stale?: (input: z.output<I>, ctx: OperationContext) => string | undefined;
}

// any keeps each operation's own schemas when a record of them is checked against this constraint
// oxlint-disable-next-line typescript/no-explicit-any
export type Operations = Record<string, Operation<any, any>>;

export interface Feature<N extends string = string, Ops extends Operations = Operations> {
  name: N;
  summary: string;
  ops: Ops;
  requires: readonly string[];
}

export type AttachHook = (app: App<unknown>, life: Life) => Promise<void> | void;

// Features flattened at construction, so the client's type never recurses through nested bundles.
export interface Bundle<X extends object = object, L extends Feature = Feature> {
  readonly features: readonly L[];
  readonly exports: X;
  readonly resources: readonly Closable[];
  readonly attach: readonly AttachHook[];

  // a part with ops is a feature, so a bundle may never carry them
  readonly ops?: never;
}

export type Part = Feature | Bundle;

export type LeafOf<P> = P extends Bundle<object, infer L> ? L : P;

export interface Space {
  list: <T>(schema: z.ZodType<T>) => Promise<T[]>;
  read: <T>(schema: z.ZodType<T>, id: string) => Promise<T | undefined>;
  put: <T extends { id: string }>(value: T) => Promise<T>;
  putOnce: <T extends { id: string }>(key: string, value: T) => Promise<T>;
  remove: (id: string) => Promise<void>;
}

export interface Store {
  space: (name: string) => Space;
  close: () => Promise<void>;
}

export interface Clock {
  now: () => Date;
}

export type Decision = 'allow' | 'ask' | 'deny';

export interface PolicyAttempt {
  actor: Actor;
  operation: string;
  input: unknown;
}

// A policy must have no side effects: the host runs it again on the frozen input at approval.
export type Policy = (attempt: PolicyAttempt) => Decision | { decision: Decision; reason: string };

export interface Step {
  runId: string;
  id: string;
  operation: string;
  input: unknown;
}

export type Outcome = 'done' | 'held' | 'denied' | 'failed';

export type Receipt = Step & { outcome: Outcome; reason: string };

export type Run<T = unknown> =
  | { kind: 'done'; steps: Receipt[]; result: T }
  | { kind: 'held'; steps: Receipt[]; pending: Step }
  | { kind: 'stopped'; steps: Receipt[]; reason: string };

export type ActivityEntry = Receipt & {
  actor: string;
  at: string;
  result?: unknown;
  error?: string;
};

export type Answer =
  | { kind: 'settled'; receipt: Receipt }
  | { kind: 'already-settled'; receipt: Receipt }
  | { kind: 'refused'; reason: string }
  | { kind: 'unknown' };

export interface ActivityFilter {
  runId?: string;
  actor?: string;
}

export interface Owner {
  answer: (stepID: string, answer: 'approve' | 'deny') => Promise<Answer>;
  pending: () => Step[];
  activity: (filter?: ActivityFilter) => ActivityEntry[];
}

export interface Limits {
  timeoutMs: number;
  maxSteps: number;
  maxResultBytes: number;
  maxCodeBytes: number;
}

export interface ProgramBridge {
  call: (path: string, input: unknown) => Promise<unknown>;
}

export interface EvaluateOptions {
  signal: AbortSignal;
  limits: Limits;
}

export type Evaluate = (
  code: string,
  bridge: ProgramBridge,
  options: EvaluateOptions,
) => Promise<unknown>;

export interface IndexEntry {
  feature: string;
  summary: string;
  operations: string[];
}

export interface ExecuteRequest {
  code: string;
}

export type Execute = ((request: ExecuteRequest, signal?: AbortSignal) => Promise<Run>) & {
  index: IndexEntry[];
};

export interface OperationDescription {
  name: string;
  signature: string;
  help: string;
  example: unknown;
}

export interface Description {
  feature: string;
  summary: string;
  operations: OperationDescription[];
}

type FeatureClient<F extends Feature> = {
  [K in keyof F['ops']]: (
    input: z.input<F['ops'][K]['input']>,
  ) => Promise<z.output<F['ops'][K]['output']>>;
};

export type Client<Fs extends readonly Feature[]> = {
  [F in Fs[number] as F['name']]: FeatureClient<F>;
} & { describe: (feature: string) => Promise<Description> };

export interface Caller<C> {
  run: <T>(program: (api: C) => Promise<T>) => Promise<Run<T>>;
  execute: Execute;
}

export interface App<C> {
  forActor: (actor: Actor, only?: readonly string[]) => Caller<C>;
  owner: Owner;

  // the limits every program run of this app gets, for the activity view and the trial record
  limits: Limits;
}

export interface Closable {
  close: () => unknown;
}

export interface Life {
  take: <R extends Closable>(open: (signal: AbortSignal) => Promise<R> | R) => Promise<R>;
  run: <T>(work: (signal: AbortSignal) => Promise<T>) => Promise<T>;
  signal: AbortSignal;
}

export interface StopReport {
  ok: boolean;
  startupError?: unknown;
  cleanupErrors: unknown[];
}

export interface Server<T> {
  ready: Promise<T>;
  stop: () => Promise<StopReport>;
}

export interface TurnCall {
  code: string;
  run: Run;
}

// What a harness records for one user request: the model it used, the tools the model could call,
// each execute call with its run, and the final reply.
export interface TurnRecord {
  model: string;
  tools: string[];
  calls: TurnCall[];
  reply: string;
}

export interface Session extends Closable {
  ask: (text: string) => Promise<TurnRecord>;
}

// A harness starts a session that exposes execute as its one tool; it never names a feature.
export type Listen = (execute: Execute, signal: AbortSignal) => Promise<Session>;
