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

// The feature and the kind of secret, which the service sets and no feature passes.
export interface SecretOwner {
  readonly feature: string;
  readonly type: string;
}

// One request the browser is about to make, in the text a scan reads.
export interface LeavingRequest {
  readonly url: string;
  readonly text: string;
}

// What the browser's own code asks before it lets anything out of a page.
export interface PageChecks {
  // Why the browser must drop the request, or null. It asks about every request it makes.
  readonly findRequestRefusal: (request: LeavingRequest) => string | null;

  // Why it must refuse a picture of the tab, or of the whole screen for null, or null when it may.
  readonly findPictureRefusal: (tab: string | null) => string | null;

  // Why it must refuse a click, a scroll, any other act on the page, or a download in the tab, or on
  // the whole screen for null. Reading the page and filling it through the door stay allowed.
  readonly findActRefusal: (tab: string | null) => string | null;
}

interface ValueToType {
  readonly control: string;
  readonly value: string;

  // the sites whose own frame may hold the control
  readonly origins: readonly string[];
}

export interface TypeRequest {
  // the address the page must still have in the same step that types each value
  readonly origin: string;
  readonly values: readonly ValueToType[];
  readonly submit: string;
  readonly signal: AbortSignal;
}

export type TypeReport =
  | { readonly kind: 'typed'; readonly text: string }

  // the page or a control had changed, and no value is left on it
  | { readonly kind: 'refused'; readonly reason: string };

// The page a tab shows now. It stands for that page alone: once the tab leaves it, typing refuses.
export interface BrowserPage {
  // the address the browser itself reports
  readonly origin: string;
  readonly type: (request: TypeRequest) => Promise<TypeReport>;

  // ends when the tab leaves the page or closes
  readonly left: Promise<void>;

  // ends when no field of the page names a card part and holds a value, in any frame
  readonly cardGone: Promise<void>;
}

export interface Browser {
  readonly readPage: (tab: string) => Promise<BrowserPage | null>;
}

// The distribution passes the browser's own code, which takes the checks it must make.
export type OpenBrowser = (checks: PageChecks) => Browser;

interface SlotVersion {
  readonly kind: 'present';
  readonly value: string;
  readonly version: number;

  // an earlier renewal was sent and nixie never learned what became of it
  readonly isUnsure: boolean;
}

// One stored secret that nixie renews. A write applies only to the version that was read.
export interface SecretSlot {
  readonly read: () => Promise<SlotVersion | { readonly kind: 'missing' }>;
  readonly write: (value: string, base: number) => Promise<'saved' | 'stale' | 'missing'>;

  // Keeps in the store whether the provider may have replaced this version with one nixie never
  // saw. It answers false when the version is no longer the stored one.
  readonly mark: (base: number, isUnsure: boolean) => Promise<boolean>;
}

type LastRead =
  | { readonly kind: 'present'; readonly value: string; readonly isUnsure: boolean }
  | { readonly kind: 'missing' };

// A withdrawn secret for its last use.
export interface LastSource {
  readonly read: (signal: AbortSignal) => Promise<LastRead>;
}

// An OAuth grant: the stored secret is the refresh token, and requests carry a short-lived one.
export interface OAuthGrant {
  readonly slot: SecretSlot;
  readonly tokenURL: string;

  // Left out, the provider has no way to be told, so ending the secret only erases it.
  readonly revokeURL?: string;

  // the provider's sites, as they were when the user signed in
  readonly origins: readonly string[];
  readonly clientID: string;

  // Left out for a public client, such as an app that signs in with a device code.
  readonly clientSecret?: SecretSource;

  // How the provider reads the request. form, as OAuth asks, when left out.
  readonly format?: 'form' | 'json';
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

// A feature names the tab. Which site it shows is the browser's word, never the feature's.
export interface FillRequest {
  readonly tab: string;
  readonly fields: readonly FillField[];
  readonly submit: string;

  // the action the fill belongs to, whose tap opens a locked secret
  readonly actionID: string;
  readonly signal: AbortSignal;
}
