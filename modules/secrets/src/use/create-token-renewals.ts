import type { Clock } from '@heynixie/kernel';
import { z } from 'zod';
import { toCleanError } from '../fetch/to-clean-error.ts';
import { buildValueForms } from '../scrub/build-value-forms.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretRead, SecretScrub } from '../types.ts';
import type { RequestsInFlight } from './create-requests-in-flight.ts';
import type { Network, OAuthGrant } from './types.ts';

export interface TokenRenewals {
  // The short-lived token of a grant, renewed first when it is about to end.
  readonly read: (key: string, grant: OAuthGrant) => Promise<SecretRead>;
  readonly drop: (key: string) => void;

  // The site refused the live token. The next read renews it, unless it was new.
  readonly dropRefused: (key: string) => void;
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

// A token with less than this left is renewed before it is used.
const RENEW_BEFORE_MS = 60_000;

// A refused token younger than this is no stale one, so renewing it would change nothing.
const STALE_AFTER_MS = 5 * 60_000;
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

  // It has a use of its own, so a request that gives up never cuts the renewal others wait for.
  const runRenewal = async (key: string, grant: OAuthGrant): Promise<LiveToken | null> => {
    const use = plan.requests.start(key);

    try {
      const stored = await grant.slot.read();

      if (stored.kind === 'missing') {
        return null;
      }

      // Only a new sign-in helps, so the provider isn't asked again.
      if (stored.isEnded) {
        throw new SecretRefusedError(ENDED_TEXT);
      }

      plan.scrub.add(stored.value);

      const reply = await sendGrant(plan, grant, {
        token: { grant_type: 'refresh_token', refresh_token: stored.value },
        url: grant.tokenURL,
        signal: use.signal,

        // From here the provider may replace the token, so the store says so before anything leaves.
        beforeSend: () => writeSent(grant, stored.version),
      });

      const body: unknown = await reply.json().catch(() => null);

      // A clear no replaced nothing. After an earlier lost answer it may mean the opposite.
      if (isGrantEnded(reply.status, body)) {
        await grant.slot.mark(stored.version, { isUnsure: stored.isUnsure, isEnded: true });

        throw new SecretRefusedError(ENDED_TEXT);
      }

      const answer = reply.ok ? body : null;
      const tokens = tokenReplySchema.safeParse(answer);

      if (!tokens.success) {
        throw new SecretRefusedError('the account service did not renew the sign-in', {
          canClear: true,
        });
      }

      plan.scrub.add(tokens.data.access_token);

      const next = tokens.data.refresh_token;

      if (next === undefined || next === stored.value) {
        await grant.slot.mark(stored.version, { isUnsure: false, isEnded: false });
      } else {
        plan.scrub.add(next);

        const written = await grant.slot.write(next, stored.version);

        if (written !== 'saved') {
          return null;
        }
      }

      // A withdrawal that landed while the provider answered.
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

  const runAlone = async (key: string, grant: OAuthGrant): Promise<LiveToken | null> => {
    try {
      return await runRenewal(key, grant);
    } finally {
      renewing.delete(key);
    }
  };

  const startRenewal = (key: string, grant: OAuthGrant): Promise<LiveToken | null> => {
    const running = renewing.get(key);

    if (running !== undefined) {
      return running;
    }

    const started = runAlone(key, grant);

    renewing.set(key, started);

    return started;
  };

  return {
    read: async (key, grant) => {
      const held = live.get(key);

      if (held !== undefined && held.endsAtMs - plan.clock.now() > RENEW_BEFORE_MS) {
        return { kind: 'present', value: held.value };
      }

      const renewed = await startRenewal(key, grant);

      if (renewed === null) {
        return { kind: 'missing' };
      }

      live.set(key, renewed);

      return { kind: 'present', value: renewed.value };
    },
    drop: (key) => {
      live.delete(key);
    },
    dropRefused: (key) => {
      const held = live.get(key);

      if (held !== undefined && plan.clock.now() - held.gotAtMs >= STALE_AFTER_MS) {
        live.delete(key);
      }
    },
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

// Posts a grant's token to its own provider, with the client's secret beside it. It goes only over
// HTTPS, and only to a site the user signed in with, whatever address a server names later.
export async function sendGrant(
  plan: Pick<TokenRenewalPlan, 'network' | 'scrub'>,
  grant: OAuthGrant,
  request: GrantRequest,
): Promise<Response> {
  const target = URL.parse(request.url);

  if (target?.protocol !== 'https:' || !grant.origins.includes(target.origin)) {
    throw new SecretRefusedError('the account names a sign-in address that nixie may not use');
  }

  const client = await readClient(plan, grant, request.signal);

  const body = { ...request.token, ...client };
  const isJSON = grant.format === 'json';
  const forms = Object.values(body).flatMap((value) => buildValueForms(value));

  await request.beforeSend?.();

  try {
    return await plan.network.fetch(target.href, {
      method: 'POST',
      headers: {
        'content-type': isJSON ? 'application/json' : 'application/x-www-form-urlencoded',
      },
      body: isJSON ? JSON.stringify(body) : new URLSearchParams(body).toString(),
      redirect: 'manual',
      signal: request.signal,
    });
  } catch (error) {
    throw toCleanError(error, forms);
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
    throw new SecretRefusedError('nixie holds no client secret for this account');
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
function isGrantEnded(status: number, body: unknown): boolean {
  if (status < 400 || status >= 500 || status === 429) {
    return false;
  }

  const parsed = errorReplySchema.safeParse(body);

  if (!parsed.success) {
    return false;
  }

  const error = parsed.data.error;
  const code = typeof error === 'string' ? error : error.code;

  return ENDED.has(code);
}
