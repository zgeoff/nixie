import type { HttpSend } from '../types.ts';
import type { Browser, Network, PageChecks, SecretSocket, SocketRequest } from '../use/types.ts';
import type { SealedSecret } from './create-sealed-secret.ts';

// What a feature calls: one fetch, with a sealed secret or without one.
export interface FetchInitWithSecret extends RequestInit {
  readonly secret?: SealedSecret;
}

export type FetchWithSecret = (url: string, init?: FetchInitWithSecret) => Promise<Response>;

// The same for a page in nixie's own browser.
export interface FillRequest {
  readonly tab: string;
  readonly fields: readonly { readonly control: string; readonly secret: SealedSecret }[];
  readonly submit: string;
  readonly signal: AbortSignal;
}

export type FillPage = (request: FillRequest) => Promise<string>;

// What the network and the browser pass a sealed secret to. It checks the site, places the value,
// hands the request to the adapter's own send, and scrubs the value from what comes back. An
// adapter that skips it has no value.
export interface Unsealing {
  readonly fetch: (
    secret: SealedSecret,
    url: string,
    init: RequestInit,
    send: HttpSend,
  ) => Promise<Response>;
  readonly connect: (
    secret: SealedSecret,
    url: string,
    request: SocketRequest,
    connect: Network['connect'],
  ) => Promise<SecretSocket>;
  readonly fillPage: (request: FillRequest, browser: Browser) => Promise<string>;

  // What the browser asks before it lets anything out of a page.
  readonly pageChecks: PageChecks;
}
