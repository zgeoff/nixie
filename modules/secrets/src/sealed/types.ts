import type { NetworkSocket, NetworkSocketRequest, SealedSecret } from '@heynixie/kernel';
import type { Browser, PageChecks, RequestOut, SocketOut } from '../use/types.ts';

// What a feature hands a page in nixie's own browser.
interface FillRequest {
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
    out: RequestOut,
  ) => Promise<Response>;
  readonly connect: (
    secret: SealedSecret,
    url: string,
    request: NetworkSocketRequest,
    out: SocketOut,
  ) => Promise<NetworkSocket>;
  readonly fillPage: (request: FillRequest, browser: Browser) => Promise<string>;

  // What the browser asks before it lets anything out of a page.
  readonly pageChecks: PageChecks;
}
