import type { JsonObject, SubjectRef } from '../core-tier/types.ts';
import type { ContactPlace } from '../places/types.ts';
import type { ActionID, ActionOrigin, Effect } from '../types.ts';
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

  // Says that a request is leaving, that its reply began or that more bytes of it came. Each starts the
  // work's time limit again. A socket's messages don't count.
  readonly noteHeard: () => void;

  // Says that no connection opened. Until then the request counts as one that left.
  readonly takeBack: () => void;
}

export interface PassState {
  readonly places: ContactPlace[];
  readonly signal: AbortSignal;
  readonly noteHeard: () => void;

  // The requests that left, and those that may have.
  leftCount: number;
}

// A place that work with no action goes to, such as a poll or a call.
export interface Reach {
  // Facts that the host already resolved for this request. A scoped reach must also
  // satisfy the rules and use limits of the caller that started the work.
  readonly scope?: { readonly uses: readonly SubjectRef[]; readonly input: JsonObject };

  // A scheme, a host and a port, such as https://api.mail.example.
  readonly origin: string;

  // The one private range its address may be in, such as 192.168.1.0/24.
  readonly within?: string;

  // An action of this feature that the user did or approved, and whose contacts held this place, with
  // the same within. It stands in for the user's answer when the rules would ask, never for a deny.
  readonly coveredBy?: ActionID;
}

// The network a service opens for a feature that uses it.
export interface WorkNetworkOptions {
  readonly origin?: ActionOrigin;
  readonly feature: string;

  // What the rules know the work by, such as calls.step. The service lists it in its works.
  readonly work: Effect;
  readonly reaches: readonly Reach[];

  // The work goes on while nixie is held, such as a call that answers the user. Other work reaches
  // nothing while a restored store waits for the user.
  readonly runsWhileHeld?: boolean;

  // Ends the network when the work ends.
  readonly signal: AbortSignal;
}

export interface WorkNetwork {
  readonly network: FeatureNetwork;
  readonly refused: readonly { readonly origin: string; readonly reason: string }[];

  // Cuts off each request, reply and socket still open.
  readonly close: () => void;
}
