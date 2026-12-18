import type { HttpSend } from '../types.ts';
import type { Browser, Network, PageChecks, SecretSocket, SocketRequest } from '../use/types.ts';
import type { SecretKey } from './create-secret-key.ts';

// What a feature calls: one fetch, with a key or without one.
export interface KeyedInit extends RequestInit {
  readonly key?: SecretKey;
}

export type KeyedFetch = (url: string, init?: KeyedInit) => Promise<Response>;

// The same for a page in nixie's own browser.
export interface FillRequest {
  readonly tab: string;
  readonly fields: readonly { readonly control: string; readonly key: SecretKey }[];
  readonly submit: string;

  // the action the fill belongs to, whose tap opens a locked secret
  readonly actionID: string;
  readonly signal: AbortSignal;
}

export type FillPage = (request: FillRequest) => Promise<string>;

// What an adapter passes a key to. It checks the site, places the value, hands the request to the
// adapter's own send, and cuts the value from what comes back. An adapter that skips it has no value.
export interface SecretKeys {
  readonly fetch: (
    key: SecretKey,
    url: string,
    init: RequestInit,
    send: HttpSend,
  ) => Promise<Response>;
  readonly connect: (
    key: SecretKey,
    url: string,
    request: SocketRequest,
    connect: Network['connect'],
  ) => Promise<SecretSocket>;
  readonly fillPage: (request: FillRequest, browser: Browser) => Promise<string>;

  // What the browser asks before it lets anything out of a page.
  readonly pageChecks: PageChecks;
}
