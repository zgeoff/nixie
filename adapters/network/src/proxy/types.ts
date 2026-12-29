// A request as the scan sees it, before it goes anywhere.
export interface ScannedRequest {
  readonly url: string;
  readonly headers: string;
  readonly body: string;

  // Whether it comes from the guest account whose driver scans what it encrypts.
  readonly isPage: boolean;
}

// Names the rule that refuses the request, or null when nothing in it is secret.
export type ScanRequest = (request: ScannedRequest) => { readonly rule: string } | null;

export interface GuestProxyOptions {
  readonly scan: ScanRequest;

  // Whether this proxy serves the browser account and answers its driver's scan requests.
  readonly carriesPages: boolean;

  // Cuts every connection and lets no more through, while the port stays taken.
  readonly signal: AbortSignal;
}

interface GuestProxy {
  readonly port: number;

  // Frees the port, which another program on this machine may then take.
  readonly close: () => void;
}

export interface GuestProxies {
  // Listens on the host's loopback.
  readonly start: (options: GuestProxyOptions) => Promise<GuestProxy>;
}

export interface ProxyHead {
  readonly method: string;
  readonly target: string;
  readonly headers: readonly ProxyHeader[];
}

export interface ProxyHeader {
  // In lower case.
  readonly name: string;

  // As it came, with each byte one character.
  readonly line: string;
  readonly value: string;
}

export interface ProxyRefusal {
  readonly status: string;
  readonly reason: string;
}
