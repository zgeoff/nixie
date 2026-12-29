import type { NetworkSocket, NetworkSocketRequest, SealedSecret } from '@heynixie/kernel';
import type {
  FillPage,
  FillReport,
  OpenedFill,
  PageChecks,
  RequestOut,
  SocketOut,
} from '../use/types.ts';

// What a feature asks of a page in nixie's own browser, inside a send's attempt.
export interface FillRequest extends Partial<Pick<OpenedFill, 'cardFields' | 'expect' | 'values'>> {
  // the context that the attempt got, which says whose tap and which shop
  readonly attempt: object;
  readonly tab: string;
  readonly fields: readonly { readonly control: string; readonly secret: SealedSecret }[];
  readonly submit: string;
  readonly submitOrigin?: string | null;
}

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
  readonly fillPage: (request: FillRequest, fillPage: FillPage) => Promise<FillReport>;

  // What the browser asks before it lets anything out of a page.
  readonly pageChecks: PageChecks;
}
