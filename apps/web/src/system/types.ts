import type {
  NixieClient as ContractNixieClient,
  WireActionResult,
  WireLiveEvent,
} from '@heynixie/contract';
import type { OpenSocket } from './connections/types.ts';
import type { PasskeyAnswer, TypedPasskey } from './passkeys/create-passkey-desk.ts';
import type { PasskeyPrompts, TapOpener } from './passkeys/types.ts';
import type { TabStorage } from './unsent/types.ts';
import type { StartTimer } from './utils/start-platform-timer.ts';

export type { OperationName, WireEvent } from '@heynixie/contract';

// The ID of one agent's inbox in a conversation. nixie files what an agent does under its inbox, and
// calls that a thread too. The main conversation's first inbox shares its conversation's ID, so a mix-up
// shows on every other page alone.
export type InboxID = string & { readonly subjectType?: 'threads.thread' };

// Whether the page is on screen. It is not while its tab is in the background or its window is
// minimized, nor once the user left it for another page and the browser keeps it for Back.
export interface PageView {
  readonly subscribeToSuspension: (onChange: (isSuspended: boolean) => void) => () => void;
  readonly isShown: () => boolean;

  // tells the listener on each change until the returned function runs, and may repeat a value
  readonly subscribe: (onChange: (isShown: boolean) => void) => () => void;
}

export interface NixieClient {
  readonly client: ContractNixieClient;
  readonly now: () => number;
  readonly page: PageView;

  // runs nothing once the page is gone, as at a lock
  readonly startTimer: StartTimer;

  // Goes on when the page is gone, for a live connection behind a lock. Whoever starts one stops it
  // when the session ends.
  readonly startLastingTimer: StartTimer;

  // aborts when the session of the page ends, and never at a lock
  readonly sessionSignal: AbortSignal;
  readonly openSocket: OpenSocket;
  readonly storage: TabStorage;

  readonly passkeys: {
    readonly prompts: PasskeyPrompts;

    // opens the page that adds a passkey, with what you typed so far, and answers once you are through it
    readonly request: (typed?: TypedPasskey) => Promise<PasskeyAnswer>;

    // What the module that keeps things locked adds to a tap. Left out when this build or this session
    // has no such module.
    readonly tapOpener?: TapOpener;
  };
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
