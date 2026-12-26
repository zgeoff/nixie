import type { ContractOutputs } from '@heynixie/contract';

// The lock of this browser as nixie answers it.
export type LockAnswer = ContractOutputs['session']['current']['lock'];

// Why a lock you pressed did not hold, with what nixie said of it.
export type LockRefusal =
  | { readonly kind: 'no-passkey' }
  | { readonly kind: 'other'; readonly reason: string };

// How the page shows the lock. An open one tells why the last lock you pressed did not hold.
export type LockState =
  | { readonly kind: 'open'; readonly refusal: LockRefusal | null }

  // The page stays under a cover, with what you typed, until nixie has answered or you come back.
  | { readonly kind: 'covered' }

  // Nothing of the page stays. isOnItsWay: nixie has not answered yet that it locked.
  | { readonly kind: 'locked'; readonly isOnItsWay: boolean };

// What the page hears from the browser.
export interface LockHandlers {
  // you left for another page, and this one may come back with Back
  readonly onLeave: () => void;

  // you came back, the tab came on screen, or the browser came online
  readonly onReturn: () => void;

  // A key, a pointer or a touch. True when the page locked before it came, so it must do nothing.
  readonly onInput: () => boolean;
}

export type SubscribeToLockEvents = (handlers: LockHandlers) => () => void;

// The lock of this browser, as its pages reach it.
export interface BrowserLock {
  // The same object until it changes.
  readonly readState: () => LockState;
  readonly subscribe: (onChange: () => void) => () => void;

  // Watches the lock until the returned function runs. onSessionChanged hears that nixie refused the
  // session, or that the browser signed in anew.
  readonly start: (onSessionChanged: () => void) => () => void;

  // Takes the lock of the session that nixie answered with, to a request made at askedAtMs.
  readonly begin: (sessionID: string, answer: LockAnswer, askedAtMs: number) => void;

  // Forgets the lock, as you sign out.
  readonly end: () => void;

  // Covers this browser at once, and tells nixie as soon as it can.
  readonly press: () => void;

  // You have seen why the last lock did not hold.
  readonly dismissRefusal: () => void;

  // Asks nixie how the lock stands.
  readonly check: () => void;

  // Covers the page until nixie says how the lock stands, because nixie refused it as locked.
  readonly cover: () => void;

  // Takes what nixie answered to an unlock.
  readonly settle: (answer: LockAnswer, askedAtMs: number) => void;

  // The number that an unlock names, or null while nothing is known.
  readonly readLockNumber: () => number | null;
  readonly readSessionID: () => string | null;
}
