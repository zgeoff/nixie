import type { ContractInputs, ContractOutputs } from '@heynixie/contract';

export type TapOptions = Extract<
  ContractOutputs['session']['askTap'],
  { kind: 'asked' }
>['options'];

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
