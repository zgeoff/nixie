import type {
  ContractRouterClient,
  InferContractRouterInputs,
  InferContractRouterOutputs,
} from '@orpc/contract';
import type { z } from 'zod';
import type { contract } from './contract/contract.ts';
import type { tapAnswer } from './contract/tap-answer.ts';
import type { wireActionResult } from './contract/wire-action-result.ts';
import type { wireListing } from './contract/wire-listing.ts';
import type { wireEvent, wireLiveEvent } from './contract/wire-live-event.ts';
import type { wirePreview } from './contract/wire-preview.ts';
import type { Operations } from './operations.ts';

export type ContractClient = ContractRouterClient<typeof contract>;

export type ContractInputs = InferContractRouterInputs<typeof contract>;

export type ContractOutputs = InferContractRouterOutputs<typeof contract>;

export type WireActionResult = z.infer<typeof wireActionResult>;

// An act that a passkey tap decides, which began no action.
export type TapAnswer = z.infer<typeof tapAnswer>;

export type WireListing = z.infer<typeof wireListing>;

export type WireEvent = z.infer<typeof wireEvent>;

export type WirePreview = z.infer<typeof wirePreview>;

export type WireLiveEvent = z.infer<typeof wireLiveEvent>;

export type OperationName = Extract<keyof Operations, string>;

export type InputOf<Name extends OperationName> = Operations[Name]['input'];

export type OutputOf<Name extends OperationName> = Operations[Name]['output'];

export type RefusalOf<Name extends OperationName> = Operations[Name]['refusal'];

type Typed = 'done' | 'refused';

// The wire result, with the parts the operation declares typed by it.
export type ResultOf<Name extends OperationName> =
  | Exclude<WireActionResult, { kind: Typed }>
  | (Extract<WireActionResult, { kind: 'done' }> & { readonly value: OutputOf<Name> })
  | (Extract<WireActionResult, { kind: 'refused' }> & { readonly refusal: RefusalOf<Name> });

// What an act answers: the action's result, or that it takes a passkey tap.
export type ActAnswerOf<Name extends OperationName> = ResultOf<Name> | TapAnswer;
