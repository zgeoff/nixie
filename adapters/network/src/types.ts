export interface NetworkOptions {
  readonly resolveHost: (host: string) => Promise<readonly string[]>;

  // the host's own networks and any other range nixie must never reach
  readonly deniedRanges: readonly string[];
}

// The certificate authority a test site signs with, or null for the system's own.
export interface Trust {
  readonly ca: string | null;
}

// The private range the user named for a host, or null for every other host.
export type ReadRange = (host: string) => Promise<string | null>;

export type NetworkFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface SocketRequest {
  readonly headers: Headers;
  readonly signal: AbortSignal;
}

// A message that is no text ends the messages with an error.
export interface NetworkSocket {
  readonly send: (text: string) => void;
  readonly messages: AsyncIterable<string>;
  readonly close: () => void;
}

export type NetworkConnect = (url: string, request: SocketRequest) => Promise<NetworkSocket>;

export interface WaysOut {
  readonly fetch: NetworkFetch;
  readonly connect: NetworkConnect;
}

export interface Network extends WaysOut {
  // The same ways out, which also reach each host the user named, at an address inside its range.
  readonly allowing: (readRange: ReadRange) => WaysOut;
}
