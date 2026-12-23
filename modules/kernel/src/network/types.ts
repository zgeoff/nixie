import type { ContactPlace } from '../places/types.ts';
import type { networkPassMark } from './network-pass-mark.ts';
import type { sealedSecretMark } from './sealed-secret-mark.ts';

// Stands for one secret in a request, on a socket or in a page. It holds no value.
export interface SealedSecret {
  readonly [sealedSecretMark]: true;
}

export interface NetworkRequest extends RequestInit {
  readonly secret?: SealedSecret;

  // The reply is given up on past this many bytes, counted after decompression: 32 MiB when left out.
  readonly maxBytes?: number;
}

export interface NetworkSocketRequest {
  readonly headers?: Headers;
  readonly signal?: AbortSignal;
  readonly secret?: SealedSecret;
}

export interface NetworkSocket extends AsyncDisposable {
  readonly send: (data: string | Uint8Array) => void;
  readonly messages: AsyncIterable<string | Uint8Array>;
  readonly close: () => void;
}

// The network of one piece of work. It reaches the places the rules allowed that work and no other,
// follows no redirect, and refuses once the work has ended.
export interface FeatureNetwork {
  readonly fetch: (url: string, init?: NetworkRequest) => Promise<Response>;
  readonly connect: (url: string, init?: NetworkSocketRequest) => Promise<NetworkSocket>;
}

// What a piece of work shows the network. Only the kernel makes one that works, and a copy is refused.
export interface NetworkPass {
  readonly [networkPassMark]: true;
}

// The network a distribution gives the kernel. It checks each pass with checkNetworkPass before it
// looks up a name or connects.
export interface PassNetwork {
  readonly fetch: (pass: NetworkPass, url: string, init?: NetworkRequest) => Promise<Response>;
  readonly connect: (
    pass: NetworkPass,
    url: string,
    init?: NetworkSocketRequest,
  ) => Promise<NetworkSocket>;
}

export interface CheckedPass {
  // Each private range the address may be in, with null for a public one. The work can name a site
  // in more than one range.
  readonly within: readonly (string | null)[];

  // Aborts when the work ends, which cuts off the request, its reply and its socket.
  readonly signal: AbortSignal;

  // Says that no connection opened. Until then the request counts as one that left.
  readonly takeBack: () => void;
}

export interface PassState {
  readonly places: ContactPlace[];
  readonly signal: AbortSignal;

  // The requests that left, and those that may have.
  leftCount: number;
}
