import type { Clock, NetworkSocket, NetworkSocketRequest } from '@heynixie/kernel';
import { findBindingRefusal } from '../fetch/find-binding-refusal.ts';
import type { OutgoingRequest } from '../fetch/find-binding-refusal.ts';
import { makeBoundFetch } from '../fetch/make-bound-fetch.ts';
import type { Binding, SecretScrub, SecretSource } from '../types.ts';
import { createRequestsInFlight } from './create-requests-in-flight.ts';
import { createTokenRenewals } from './create-token-renewals.ts';
import { createTypedValues } from './create-typed-values.ts';
import { endWithBody } from './end-with-body.ts';
import { findUseRefusal } from './find-use-refusal.ts';
import { openSecretSocket } from './open-secret-socket.ts';
import { runPageFill } from './run-page-fill.ts';
import { sendGrant } from './send-grant.ts';
import { toWebBinding } from './to-web-binding.ts';
import type {
  Browser,
  HeldFill,
  HeldUse,
  LastSource,
  PageChecks,
  RequestOut,
  SecretUse,
  SignInTrouble,
  SocketOut,
} from './types.ts';
import { waitOrStop } from './wait-or-stop.ts';

export interface SecretDoorPlan {
  readonly clock: Clock;
  readonly scrub: SecretScrub;
}

export interface SecretDoor {
  readonly fetch: (
    held: HeldUse,
    url: string,
    init: RequestInit,
    out: RequestOut,
  ) => Promise<Response>;
  readonly connect: (
    held: HeldUse,
    url: string,
    request: NetworkSocketRequest,
    out: SocketOut,
  ) => Promise<NetworkSocket>;
  readonly fillPage: (fill: HeldFill, browser: Browser) => Promise<string>;
  readonly pageChecks: PageChecks;

  // Ends every use of a secret that was given a new value or a new sign-in.
  readonly cut: (ref: string) => void;

  // Ends every use of a removed secret. A renewal under way goes on alone, because the provider may be
  // about to answer with a token that only it can end.
  readonly cutRemoved: (ref: string) => void;

  // Ends each request and socket that the secret's new sites leave out, and each page fill. A renewal
  // goes on, because the provider may have replaced the token already.
  readonly cutRequests: (ref: string, sites: Binding | null) => void;

  // Why a sign-in's renewals fail, or null.
  readonly getTrouble: (ref: string) => SignInTrouble | null;

  // Renews a sign-in now, though nobody uses it. Throws what the renewal met.
  readonly renew: (use: SecretUse) => Promise<void>;

  // Tells the provider to end a removed grant. It never throws, because nothing waits on it.
  readonly revoke: (
    use: SecretUse,
    last: LastSource,
    signal: AbortSignal,
  ) => Promise<'ended' | 'refused' | 'unknown'>;
}

// The one place a secret leaves nixie: in a request, on a socket, or typed into a page. Every check
// is here. A transport is handed what it may send and gives back the reply, so it can't skip one.
export function createSecretDoor(plan: SecretDoorPlan): SecretDoor {
  const requests = createRequestsInFlight();
  const renewing = createRequestsInFlight();
  const renewals = createTokenRenewals({ ...plan, requests: renewing });
  const typed = createTypedValues(plan.scrub);

  const toSource = (use: SecretUse): SecretSource => {
    const grant = use.grant;

    return grant === undefined
      ? use.source
      : {
          read: (signal) => waitOrStop(() => renewals.read(use.ref, grant), signal),
          readAfterRefusal: (refused, signal) =>
            waitOrStop(() => renewals.readAfterRefusal(use.ref, grant, refused), signal),
        };
  };

  return {
    pageChecks: typed.checks,
    fetch: async (held, url, init, out) => {
      const named = toOutgoing(url, init);

      // It can be cut off from here, before anything of the secret is read.
      const request = requests.start(
        held.ref,
        joinSignals(init.signal, out.signal),
        (sites) => named !== null && findBindingRefusal(sites, named) === null,
      );

      let reply: Response;

      try {
        const use = await held.readUse();

        const boundFetch = makeBoundFetch({
          binding: use.binding,
          findRefusal: (outgoing) => findUseRefusal(use, out, outgoing),
          source: toSource(use),
          send: out.send,
          scrub: plan.scrub,
        });

        reply = await boundFetch(url, { ...init, signal: request.signal });
      } catch (error) {
        request.end();
        throw error;
      }

      return endWithBody(reply, request);
    },

    connect: async (held, url, given, out) => {
      const outgoing = toOutgoing(toWebAddress(url), given);

      const request = requests.start(
        held.ref,
        joinSignals(given.signal, out.signal),
        (sites) => outgoing !== null && findBindingRefusal(toWebBinding(sites), outgoing) === null,
      );

      let use: SecretUse;

      try {
        use = await held.readUse();
      } catch (error) {
        request.end();
        throw error;
      }

      return openSecretSocket(
        {
          out,
          use,
          scrub: plan.scrub,
          source: toSource(use),
          headers: given.headers ?? new Headers(),
          request,
        },
        url,
      );
    },

    fillPage: async (fill, browser) => {
      const started = fill.fields.map((field) => requests.start(field.held.ref, fill.signal));
      const signal = AbortSignal.any(started.map((request) => request.signal));

      try {
        const fields = await Promise.all(
          fill.fields.map(async (field) => ({
            control: field.control,
            use: await field.held.readUse(),
          })),
        );

        return await runPageFill(
          { browser, typed, scrub: plan.scrub },
          { ...fill, fields },
          signal,
        );
      } finally {
        for (const request of started) {
          request.end();
        }
      }
    },

    cut: (ref) => {
      requests.cut(ref);
      renewing.cut(ref);
      renewals.leave(ref);
    },

    cutRemoved: (ref) => {
      requests.cut(ref);
      renewals.leave(ref);
    },

    cutRequests: (ref, sites) => {
      requests.cut(ref, sites);
    },

    getTrouble: renewals.getTrouble,

    renew: async (use) => {
      if (use.grant !== undefined) {
        await renewals.renew(use.ref, use.grant);
      }
    },

    revoke: async (use, last, signal) => {
      const grant = use.grant;
      const revokeURL = grant?.revokeURL;

      // A value nixie can't open can't be sent, so the provider may still hold it.
      const read = await last.read(signal).catch(() => null);

      if (read === null) {
        return 'unknown';
      }

      if (grant === undefined || revokeURL === undefined || read.kind === 'missing') {
        return 'refused';
      }

      plan.scrub.add(read.value);

      const reply = await sendGrant(plan, grant, {
        work: 'secrets.revoke',
        url: revokeURL,
        runsWhileHeld: false,
        token: { token: read.value },
        signal,
      }).catch(() => null);

      // A provider says yes to ending a token it has already replaced, so that yes proves nothing. One
      // that fails may have ended it.
      if (reply === null || reply.status >= 500 || (reply.isOK && read.isUnsure)) {
        return 'unknown';
      }

      return reply.isOK ? 'ended' : 'refused';
    },
  };
}

// What the binding is asked about a request, or null for an address that is none.
function toOutgoing(
  address: string,
  init: Pick<RequestInit, 'headers' | 'method'>,
): OutgoingRequest | null {
  const url = URL.parse(address);
  const method = (init.method ?? 'GET').toUpperCase();

  return url === null ? null : { url, method, headers: new Headers(init.headers) };
}

function joinSignals(given: AbortSignal | null | undefined, work: AbortSignal): AbortSignal {
  return given === null || given === undefined ? work : AbortSignal.any([given, work]);
}

// The web address of a socket's host, which the binding is asked about.
function toWebAddress(address: string): string {
  return URL.parse(address)?.href.replace(/^ws/u, 'http') ?? address;
}
