import type { Clock, NetworkSocket, NetworkSocketRequest } from '@heynixie/kernel';
import type { OutgoingRequest } from '../fetch/find-binding-refusal.ts';
import { makeBoundFetch } from '../fetch/make-bound-fetch.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretScrub, SecretSource, Sites } from '../types.ts';
import { createBindingWatch } from './create-binding-watch.ts';
import { createRequestsInFlight } from './create-requests-in-flight.ts';
import { createTokenRenewals } from './create-token-renewals.ts';
import { createTypedValues } from './create-typed-values.ts';
import { endWithBody } from './end-with-body.ts';
import { openSecretSocket } from './open-secret-socket.ts';
import { runPageFill } from './run-page-fill.ts';
import type { OpenSealed } from './run-page-fill.ts';
import { sendGrant } from './send-grant.ts';
import { toWebSites } from './to-web-sites.ts';
import type {
  FillPage,
  FillReport,
  HeldFill,
  HeldUse,
  LastSource,
  PageChecks,
  RequestOut,
  SecretUse,
  SocketOut,
} from './types.ts';
import { waitOrStop } from './wait-or-stop.ts';

export interface SecretDoorPlan {
  readonly clock: Clock;
  readonly scrub: SecretScrub;
  readonly openSealed: OpenSealed;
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
  readonly fillPage: (fill: HeldFill, fillPage: FillPage) => Promise<FillReport>;
  readonly pageChecks: PageChecks;

  // Ends every use of a secret that was given a new value or a new sign-in.
  readonly cutGrant: (ref: string, grantID: string) => void;
  readonly cut: (ref: string) => void;

  // Ends every use of a removed secret. A renewal under way goes on alone, because the provider may be
  // about to answer with a token that only it can end.
  readonly cutRemoved: (ref: string) => void;

  // Ends each request and socket that the secret's new sites leave out, and each page fill. A renewal
  // goes on, because the provider may have replaced the token already.
  readonly cutRequests: (ref: string, sites: Sites | null) => void;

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
      if (
        held.removalURL !== undefined &&
        (held.removalURL !== url ||
          init.method !== 'DELETE' ||
          (init.body !== undefined && init.body !== null) ||
          init.headers !== undefined)
      ) {
        throw new SecretRefusedError('Only this temporary file may be removed.');
      }

      if (held.isUpload === true && init.method?.toUpperCase() === 'DELETE') {
        throw new SecretRefusedError('Use the upload receipt to remove its file.');
      }

      const watch = createBindingWatch(toOutgoing(url, init));

      // It can be cut off from here, before anything of the secret is read.
      const request = requests.start(
        held.ref,
        joinSignals(init.signal, out.signal),
        watch.mayGoOn,
        held.grantID,
      );

      let reply: Response;

      try {
        const use = await held.readUse();

        const boundFetch = makeBoundFetch({
          pickBinding: (outgoing) => watch.pick(use, out, outgoing),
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
      if (held.removalURL !== undefined || held.isUpload === true) {
        throw new SecretRefusedError('An upload cannot open a socket.');
      }

      const watch = createBindingWatch(toOutgoing(toWebAddress(url), given));

      const request = requests.start(
        held.ref,
        joinSignals(given.signal, out.signal),
        (sites) => watch.mayGoOn(toWebSites(sites)),
        held.grantID,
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
          pickBinding: (outgoing) =>
            watch.pick({ ...use, sites: toWebSites(use.sites) }, out, outgoing),
          scrub: plan.scrub,
          source: toSource(use),
          headers: given.headers ?? new Headers(),
          request,
        },
        url,
      );
    },

    fillPage: async (fill, fillPage) => {
      const started = fill.fields.map((field) => requests.start(field.held.ref));

      // A fill with no secret has only the attempt to stop it.
      const signal = AbortSignal.any([
        fill.attempt.signal,
        ...started.map((request) => request.signal),
      ]);

      try {
        return await runPageFill(
          { typed, scrub: plan.scrub, openSealed: plan.openSealed },
          fill,
          signal,
          fillPage,
        );
      } finally {
        for (const request of started) {
          request.end();
        }
      }
    },

    cutGrant: (ref, grantID) => {
      requests.cut(ref, null, grantID);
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
