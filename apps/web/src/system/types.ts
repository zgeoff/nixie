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

// Every ending of an action but one that ran or one a stopping nixie stopped before it began. A
// stop after the action began may have run part of it, so it is final. A send that gave no value is
// unfinished too: its answer is still to come, or it ended with none.
export type UnfinishedResult =
  | Exclude<WireActionResult, { kind: 'done' | 'sending' | 'sent' | 'stopped' }>
  | (Extract<WireActionResult, { kind: 'stopped' }> & { readonly hasBegun: true })
  | Omit<Extract<WireActionResult, { kind: 'sending' }>, 'value'>
  | Omit<Extract<WireActionResult, { kind: 'sent' }>, 'value'>;
