import type { Operation, Parsed, ReminderOperations } from '@heynixie/handoff/runtime';
import type { HistoryOperations } from './build-history-operations';

export interface Actor {
  readonly id: string;
  readonly role: string;
}

export type Decision =
  | { readonly kind: 'allow' }
  | { readonly kind: 'deny'; readonly reason: string };

export type HeadlessOperations = ReminderOperations & HistoryOperations;

export type OperationName = Extract<keyof HeadlessOperations, string>;

export type InputOf<Op> = Op extends { readonly parse: (input: unknown) => Parsed<infer Input> }
  ? Input
  : never;

export type OutputOf<Op> = Op extends { readonly run: (input: never) => Promise<infer Output> }
  ? Output
  : never;

// Each operation's input and output, read off the operations the features supply.
export type OperationShapes = {
  readonly [Name in OperationName]: {
    readonly input: InputOf<HeadlessOperations[Name]>;
    readonly output: OutputOf<HeadlessOperations[Name]>;
  };
};

// The same operations, indexed so that a generic name keeps its input and output together.
export type OperationTable = {
  readonly [Name in OperationName]: Operation<
    OperationShapes[Name]['input'],
    OperationShapes[Name]['output']
  >;
};

// Any map of operation names to their input and output.
export type ShapeMap<Shapes> = {
  readonly [Name in keyof Shapes]: { readonly input: unknown; readonly output: unknown };
};

// One call as a policy sees it: the name narrows the input, so a rule can read its fields.
export type PolicyCallOf<Shapes extends ShapeMap<Shapes>> = {
  readonly [Name in keyof Shapes & string]: {
    readonly actor: Actor;
    readonly operation: Name;
    readonly input: Shapes[Name]['input'];
  };
}[keyof Shapes & string];

export type PolicyCall = PolicyCallOf<OperationShapes>;

export type Policy = (call: PolicyCall) => Promise<Decision>;

export type CallResult<Output> =
  | { readonly kind: 'done'; readonly value: Output }
  | { readonly kind: 'denied'; readonly reason: string }
  | { readonly kind: 'invalid'; readonly issue: string }
  | { readonly kind: 'out-of-scope'; readonly operation: string }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'stopped' };

// Calls for one actor, limited to the operations its grant names.
export interface Client<Grant extends OperationName = OperationName> {
  readonly call: <Name extends Grant>(
    operation: Name,
    input: OperationShapes[Name]['input'],
  ) => Promise<CallResult<OperationShapes[Name]['output']>>;
}
