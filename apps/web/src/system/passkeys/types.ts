import type { ContractInputs, ContractOutputs } from '@heynixie/contract';

export type AskedTap = Extract<ContractOutputs['session']['askTap'], { kind: 'asked' }>;

export type TapOptions = AskedTap['options'];

export type PasskeyOptions = Extract<
  ContractOutputs['session']['beginPasskey'],
  { kind: 'begun' }
>['options'];

export type PasskeyResponse = ContractInputs['session']['finishPasskey']['response'];

export interface AnsweredPrompt {
  readonly kind: 'answered';
  readonly response: PasskeyResponse;
  readonly credentialID: string;

  // What the passkey derived from the salt in the options, or null when it derived nothing. It stays in
  // this browser.
  readonly derived: Uint8Array<ArrayBuffer> | null;
}

// How the browser's passkey sheet ended. needs-press: the browser opens the sheet only in answer to a
// press, and the last one is too long ago.
export type PromptEnd =
  | AnsweredPrompt
  | { readonly kind: 'needs-press' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed' };

// The browser's own passkey sheets.
export interface PasskeyPrompts {
  readonly tap: (options: TapOptions) => Promise<PromptEnd>;
  readonly makePasskey: (options: PasskeyOptions) => Promise<PromptEnd>;
}

export type PressChoice = 'continue' | 'cancel';

// needs-replace: nixie takes a passkey here only when it removes the others.
export type AddWithPasskeyEnd =
  | { readonly kind: 'added'; readonly passkeyID: string }
  | { readonly kind: 'needs-replace' }
  | { readonly kind: 'not-added'; readonly sentence: string };

// Adds a passkey that one you have allows, in place of a code. The browser may want another press
// before it opens a sheet, which waitForPress asks for.
export type AddWithPasskey = (
  label: string | null,
  waitForPress: () => Promise<PressChoice>,
) => Promise<AddWithPasskeyEnd>;

type KeyCopy = NonNullable<ContractInputs['session']['finishPasskey']['keyCopy']>;

// Holds a key until a new passkey has its own copy of it.
export interface KeyCopier {
  // null when the new passkey can take no copy as it is made
  readonly createCopy: (made: AnsweredPrompt) => Promise<KeyCopy | null>;

  // Overwrites the key.
  readonly close: () => void;
}

// Why a passkey can't open what a press needs, in a sentence for you.
export interface TapClosed {
  readonly kind: 'lock-closed';
  readonly sentence: string;
}

// The key to send beside a tap, for the one act that the tap allows.
type TapKey = NonNullable<NonNullable<ContractInputs['operations']['act']['tap']>['key']>;

// What a module adds to the tap of a press that needs something it keeps locked.
export interface TapOpener {
  // The options to open the sheet with, which may offer fewer passkeys than nixie would take.
  readonly pickOptions: (
    asked: AskedTap,
  ) => { readonly kind: 'offered'; readonly options: TapOptions } | TapClosed;

  // none: the press needs nothing locked.
  readonly openKey: (
    asked: AskedTap,
    answered: AnsweredPrompt,
  ) => Promise<
    { readonly kind: 'opened'; readonly key: TapKey } | { readonly kind: 'none' } | TapClosed
  >;
}
