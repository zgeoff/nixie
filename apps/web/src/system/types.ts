import type {
  NixieClient as ContractNixieClient,
  WireActionResult,
  WireLiveEvent,
} from '@heynixie/contract';
import type { StartTimer } from './utils/start-platform-timer.ts';

export type { OperationName, WireEvent } from '@heynixie/contract';

export interface NixieClient {
  readonly client: ContractNixieClient;
  readonly now: () => number;
  readonly startTimer: StartTimer;
}

export type LiveEvent = WireLiveEvent;

type SentResult = Extract<WireActionResult, { kind: 'sent' }>;

// Every ending of an action but one that ran, one a stopping nixie stopped before it began, a send
// still out and a send that went through. A stop after the action began may have run part of it,
// so it is final. A send that failed, ended unknown or was called off is unfinished too.
export type UnfinishedResult =
  | Exclude<WireActionResult, { kind: 'done' | 'stopped' | 'sending' | 'sent' }>
  | (Extract<WireActionResult, { kind: 'stopped' }> & { readonly hasBegun: true })
  | (SentResult & { readonly outcome: Exclude<SentResult['outcome'], { kind: 'done' }> });
