import { SendRefusedError } from '@heynixie/kernel';
import type { Clock } from '@heynixie/kernel';
import { z } from 'zod';
import { toCleanError } from '../fetch/to-clean-error.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretRead, SecretScrub } from '../types.ts';
import { buildRenewalDueAtMs } from './build-renewal-due-at-ms.ts';
import type { RequestsInFlight } from './create-requests-in-flight.ts';
import { GrantFailureError } from './grant-failure-error.ts';
import type { Network, OAuthGrant, SignInTrouble } from './types.ts';

export interface TokenRenewals {
  // The short-lived token of a grant, renewed first when it is about to end.
  readonly read: (ref: string, grant: OAuthGrant) => Promise<SecretRead>;

  // Renews a grant now, for one that nobody used for as long as the provider may keep it idle.
  readonly renew: (ref: string, grant: OAuthGrant) => Promise<void>;

  // The token to use after a site refused one, whatever that one's age: the live token when it is
  // another already, or else a new one.
  readonly readAfterRefusal: (
    ref: string,
    grant: OAuthGrant,
    refused: string,
  ) => Promise<SecretRead>;
  readonly drop: (ref: string) => void;

  // null while renewals work, and after a restart until one fails.
  readonly getTrouble: (ref: string) => SignInTrouble | null;
}

export interface TokenRenewalPlan {
  readonly network: Pick<Network, 'fetch'>;
  readonly clock: Clock;
  readonly scrub: SecretScrub;
  readonly requests: RequestsInFlight;
}

interface LiveToken {
  readonly value: string;
  readonly gotAtMs: number;
  readonly endsAtMs: number;
}

const ENDED_TEXT = 'the account must be signed in again';

const tokenReplySchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive().default(3600),
});

// Renews each grant once however many requests wait for it. The short-lived token stays in memory,
// and a new refresh token is stored before the token it came with is used.
export function createTokenRenewals(plan: TokenRenewalPlan): TokenRenewals {
  const live = new Map<string, LiveToken>();
  const renewing = new Map<string, Promise<LiveToken | null>>();
  const troubles = new Map<string, SignInTrouble>();

  // It has a use of its own, so a request that gives up never cuts the renewal others wait for.
  const runRenewal = async (ref: string, grant: OAuthGrant): Promise<LiveToken | null> => {
    const use = plan.requests.start(ref);

    try {
      const stored = await grant.slot.read();

      if (stored.kind === 'missing') {
        return null;
      }

      // Only a new sign-in helps, so the provider isn't asked again.
      if (stored.isEnded) {
        throw new SecretRefusedError(ENDED_TEXT, { why: 'ended' });
      }

      plan.scrub.add(stored.value);

      const reply = await sendGrant(plan, grant, {
        token: { grant_type: 'refresh_token', refresh_token: stored.value },
        url: grant.tokenURL,
        signal: use.signal,

        // From here the provider may replace the token, so the store says so before anything
        // leaves.
        beforeSend: () => writeSent(grant, stored.version),
      });

      // A clear no replaced nothing. After an earlier lost answer it may mean the opposite.
      if (isGrantEnded(reply)) {
        await grant.slot.mark(stored.version, { isUnsure: stored.isUnsure, isEnded: true });

        throw new SecretRefusedError(ENDED_TEXT, { why: 'ended' });
      }

      const okBody = reply.isOK ? reply.body : null;
      const tokens = tokenReplySchema.safeParse(okBody);

      if (!tokens.success) {
        throw new GrantFailureError('the account service did not renew the sign-in', {
          canClear: true,
          why: 'renewal-failed',
          trouble: reply.status === 429 || reply.status >= 500 ? 'busy' : 'refused',
        });
      }

      plan.scrub.add(tokens.data.access_token, { sameAs: stored.value });

      const next = tokens.data.refresh_token;

      if (next === undefined || next === stored.value) {
        await grant.slot.mark(stored.version, { isUnsure: false, isEnded: false });
      } else {
        plan.scrub.add(next, { sameAs: stored.value });

        const written = await grant.slot.write(next, stored.version);

        if (written !== 'saved') {
          return null;
        }
      }

      // A removal that landed while the provider answered.
      use.signal.throwIfAborted();

      const gotAtMs = plan.clock.now();

      return {
        value: tokens.data.access_token,
        gotAtMs,
        endsAtMs: gotAtMs + tokens.data.expires_in * 1000,
      };
    } finally {
      use.end();
    }
  };

  const runAlone = async (ref: string, grant: OAuthGrant): Promise<LiveToken | null> => {
    try {
      const renewed = await runRenewal(ref, grant);

      troubles.delete(ref);

      return renewed;
    } catch (error) {
      if (error instanceof GrantFailureError) {
        const sinceMs = troubles.get(ref)?.sinceMs ?? plan.clock.now();

        troubles.set(ref, { sinceMs, reason: error.trouble });
      } else if (error instanceof SecretRefusedError && error.why === 'ended') {
        troubles.delete(ref);
      }

      throw error;
    } finally {
      renewing.delete(ref);
    }
  };

  const startRenewal = (ref: string, grant: OAuthGrant): Promise<LiveToken | null> => {
    const running = renewing.get(ref);

    if (running !== undefined) {
      return running;
    }

    const started = runAlone(ref, grant);

    renewing.set(ref, started);

    return started;
  };

  const readFresh = async (ref: string, grant: OAuthGrant): Promise<SecretRead> => {
    const renewed = await startRenewal(ref, grant);

    if (renewed === null) {
      return { kind: 'missing' };
    }

    live.set(ref, renewed);

    return { kind: 'present', value: renewed.value };
  };

  const findLive = (ref: string): LiveToken | null => {
    const held = live.get(ref);

    return held === undefined || isRenewalDue(held, plan.clock.now()) ? null : held;
  };

  return {
    read: (ref, grant) => {
      const held = findLive(ref);

      return held === null
        ? readFresh(ref, grant)
        : Promise.resolve({ kind: 'present', value: held.value });
    },
    readAfterRefusal: (ref, grant, refused) => {
      const held = findLive(ref);

      if (held !== null && held.value !== refused) {
        return Promise.resolve({ kind: 'present', value: held.value });
      }

      live.delete(ref);

      return readFresh(ref, grant);
    },
    renew: async (ref, grant) => {
      live.delete(ref);

      const renewed = await startRenewal(ref, grant);

      if (renewed !== null) {
        live.set(ref, renewed);
      }
    },
    drop: (ref) => {
      live.delete(ref);
      troubles.delete(ref);
    },
    getTrouble: (ref) => troubles.get(ref) ?? null,
  };
}

async function writeSent(grant: OAuthGrant, version: number): Promise<void> {
  const isMarked = await grant.slot.mark(version, { isUnsure: true, isEnded: false });

  if (!isMarked) {
    throw new SecretRefusedError('the account changed as nixie was about to renew it');
  }
}

interface GrantRequest {
  readonly token: Readonly<Record<string, string>>;
  readonly url: string;
  readonly signal: AbortSignal;

  // runs once nothing but the network stands between the token and the provider
  readonly beforeSend?: () => Promise<void>;
}

// What a provider answered, read in full within the time it has.
export interface GrantReply {
  readonly status: number;
  readonly isOK: boolean;

  // null when the body is no JSON
  readonly body: unknown;
}

// How long a provider has to answer a token request, as v1 gave it.
const GRANT_TIMEOUT_MS = 30_000;

// Posts a grant's token to its own provider, with the client's secret beside it. It goes only over
// HTTPS, and only to a site the user signed in with, whatever address a server names later.
export async function sendGrant(
  plan: Pick<TokenRenewalPlan, 'network' | 'scrub' | 'clock'>,
  grant: OAuthGrant,
  request: GrantRequest,
): Promise<GrantReply> {
  const target = URL.parse(request.url);

  if (target?.protocol !== 'https:' || !grant.origins.includes(target.origin)) {
    throw new GrantFailureError('the account names a sign-in address that nixie may not use', {
      trouble: 'denied',
    });
  }

  const client = await readClient(plan, grant, request.signal);

  const body = { ...request.token, ...client };
  const isJSON = grant.format === 'json';
  const forms = Object.values(body).flatMap((value) => plan.scrub.buildForms(value));

  await request.beforeSend?.();

  const late = new AbortController();
  const answered = new AbortController();

  void abortWhenLate(plan.clock, late, answered.signal);

  try {
    const reply = await plan.network.fetch(target.href, {
      method: 'POST',
      headers: {
        'content-type': isJSON ? 'application/json' : 'application/x-www-form-urlencoded',
      },
      body: isJSON ? JSON.stringify(body) : new URLSearchParams(body).toString(),
      redirect: 'manual',
      signal: AbortSignal.any([request.signal, late.signal]),
    });

    const text = await reply.text();

    return { status: reply.status, isOK: reply.ok, body: parseJSONBody(text) };
  } catch (error) {
    const cleaned = toCleanError(error, forms);

    // the secret was removed or changed, or nixie is stopping, which says nothing of the provider
    if (request.signal.aborted) {
      throw cleaned;
    }

    if (cleaned instanceof SendRefusedError) {
      throw new GrantFailureError(cleaned.message, {
        canClear: cleaned.canClear,
        trouble: 'denied',
      });
    }

    throw new GrantFailureError(cleaned.message, {
      canClear: true,
      why: 'renewal-failed',
      trouble: 'no-answer',
    });
  } finally {
    answered.abort();
  }
}

async function abortWhenLate(
  clock: Clock,
  late: AbortController,
  answered: AbortSignal,
): Promise<void> {
  await clock.sleep(GRANT_TIMEOUT_MS, answered);

  if (!answered.aborted) {
    late.abort(new Error(`the account service gave no answer within ${GRANT_TIMEOUT_MS} ms`));
  }
}

function parseJSONBody(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return null;
  }
}

async function readClient(
  plan: Pick<TokenRenewalPlan, 'scrub'>,
  grant: OAuthGrant,
  signal: AbortSignal,
): Promise<Readonly<Record<string, string>>> {
  if (grant.clientSecret === undefined) {
    return { client_id: grant.clientID };
  }

  const client = await grant.clientSecret.read(signal);

  if (client.kind === 'missing') {
    throw new GrantFailureError('nixie holds no client secret for this account', {
      why: 'missing',
      trouble: 'refused',
    });
  }

  plan.scrub.add(client.value);

  return { client_id: grant.clientID, client_secret: client.value };
}

// OAuth names the error in a string. Some providers put it in an object's code.
const errorObjectSchema = z.object({ code: z.string() });

const errorReplySchema = z.object({
  error: z.string().or(errorObjectSchema),
});

// The provider's words for a grant, or a client, that it will never accept again.
const ENDED: ReadonlySet<string> = new Set([
  'invalid_grant',
  'invalid_client',
  'unauthorized_client',
  'refresh_token_expired',
  'refresh_token_reused',
  'refresh_token_invalidated',
]);

// A provider that is busy or broken says nothing about the grant, whatever words it uses.
function isGrantEnded(reply: GrantReply): boolean {
  if (reply.status < 400 || reply.status >= 500 || reply.status === 429) {
    return false;
  }

  const parsed = errorReplySchema.safeParse(reply.body);

  if (!parsed.success) {
    return false;
  }

  const error = parsed.data.error;
  const code = typeof error === 'string' ? error : error.code;

  return ENDED.has(code);
}

function isRenewalDue(token: LiveToken, nowMs: number): boolean {
  return nowMs >= buildRenewalDueAtMs(token);
}
