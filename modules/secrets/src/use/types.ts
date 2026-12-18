import type { SecretRef } from '../stored/types.ts';
import type { Binding, HttpSend, SecretSource } from '../types.ts';

export interface SecretSocket {
  readonly send: (text: string) => void;
  readonly messages: AsyncIterable<string>;
  readonly close: () => void;
}

interface SocketRequest {
  readonly headers: Headers;
  readonly signal: AbortSignal;
}

// What the distribution passes in. Both check each address and connect to the one they checked.
export interface Network {
  readonly fetch: HttpSend;
  readonly connect: (url: string, request: SocketRequest) => Promise<SecretSocket>;
}

// A page of nixie's own browser, by the address the browser reports for it.
export interface BrowserPage {
  readonly tab: string;
  readonly origin: string;
}

// One request the browser is about to make, in the text a scan reads.
export interface LeavingRequest {
  readonly url: string;
  readonly text: string;
}

interface TypedValue {
  readonly control: string;
  readonly value: string;
}

export interface PageFill {
  readonly page: BrowserPage;
  readonly values: readonly TypedValue[];
  readonly submit: string;

  // Why the browser must drop the request, or null when it may go. The browser asks about every
  // request it makes while the values are in the page.
  readonly findRefusal: (request: LeavingRequest) => string | null;
  readonly signal: AbortSignal;
}

// Types the values and presses the control. The distribution passes the browser's own, so a feature
// that asks for a fill never holds a value. It returns the page's text after.
export type FillPage = (fill: PageFill) => Promise<string>;

interface SlotVersion {
  readonly kind: 'present';
  readonly value: string;
  readonly version: number;
}

// One stored secret that nixie renews. A write applies only to the version that was read.
export interface SecretSlot {
  readonly read: () => Promise<SlotVersion | { readonly kind: 'missing' }>;
  readonly write: (value: string, base: number) => Promise<'saved' | 'stale' | 'missing'>;
}

// An OAuth grant: the stored secret is the refresh token, and requests carry a short-lived one.
export interface OAuthGrant {
  readonly slot: SecretSlot;
  readonly tokenURL: string;
  readonly revokeURL: string;
  readonly clientID: string;
  readonly clientSecret: SecretSource;
}

export interface SecretUse {
  readonly ref: SecretRef;
  readonly source: SecretSource;
  readonly binding: Binding;
  readonly grant?: OAuthGrant;
}

interface FillField {
  readonly control: string;
  readonly use: SecretUse;
}

export interface FillRequest {
  readonly page: BrowserPage;
  readonly fields: readonly FillField[];
  readonly submit: string;

  // the action the fill belongs to, whose tap opens a locked secret
  readonly actionID: string;
  readonly signal: AbortSignal;
}
