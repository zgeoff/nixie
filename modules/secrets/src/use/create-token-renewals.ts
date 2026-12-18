import type { Clock } from '@heynixie/kernel';
import { z } from 'zod';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretRead, SecretScrub } from '../types.ts';
import type { RequestsInFlight } from './create-requests-in-flight.ts';
import type { Network, OAuthGrant } from './types.ts';

export interface TokenRenewals {
  // The short-lived token of a grant, renewed first when it is about to end.
  readonly read: (ref: string, grant: OAuthGrant) => Promise<SecretRead>;
  readonly drop: (ref: string) => void;
}

export interface TokenRenewalPlan {
  readonly network: Pick<Network, 'fetch'>;
  readonly clock: Clock;
  readonly scrub: SecretScrub;
  readonly requests: RequestsInFlight;
}

interface LiveToken {
  readonly value: string;
  readonly endsAtMs: number;
}

// A token with less than this left is renewed before it is used.
const RENEW_BEFORE_MS = 60_000;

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
  const runRenewal = async (ref: string, grant: OAuthGrant): Promise<LiveToken | null> => {
    const use = plan.requests.start(ref);

    try {
      const stored = await grant.slot.read();

      if (stored.kind === 'missing') {
        return null;
      }

      plan.scrub.add(stored.value);

      const reply = await sendGrant(plan, grant, {
        token: { grant_type: 'refresh_token', refresh_token: stored.value },
        url: grant.tokenURL,
        signal: use.signal,
      });

      const body: unknown = await reply.json().catch(() => null);

      if (!reply.ok) {
        throw toRenewalRefusal(body);
      }

      const tokens = tokenReplySchema.safeParse(body);

      if (!tokens.success) {
        throw toRenewalRefusal(null);
      }

      plan.scrub.add(tokens.data.access_token);

      const next = tokens.data.refresh_token;

      if (next !== undefined && next !== stored.value) {
        plan.scrub.add(next);

        const written = await grant.slot.write(next, stored.version);

        if (written !== 'saved') {
          return null;
        }
      }

      // A withdrawal that landed while the provider answered.
      use.signal.throwIfAborted();

      return {
        value: tokens.data.access_token,
        endsAtMs: plan.clock.now() + tokens.data.expires_in * 1000,
      };
    } finally {
      use.end();
    }
  };

  const runAlone = async (ref: string, grant: OAuthGrant): Promise<LiveToken | null> => {
    try {
      return await runRenewal(ref, grant);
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

  return {
    read: async (ref, grant) => {
      const held = live.get(ref);

      if (held !== undefined && held.endsAtMs - plan.clock.now() > RENEW_BEFORE_MS) {
        return { kind: 'present', value: held.value };
      }

      const renewed = await startRenewal(ref, grant);

      if (renewed === null) {
        return { kind: 'missing' };
      }

      live.set(ref, renewed);

      return { kind: 'present', value: renewed.value };
    },
    drop: (ref) => {
      live.delete(ref);
    },
  };
}

interface GrantRequest {
  readonly token: Readonly<Record<string, string>>;
  readonly url: string;
  readonly signal: AbortSignal;
}

// Posts a grant's token to its own provider, with the client's secret beside it.
export async function sendGrant(
  plan: Pick<TokenRenewalPlan, 'network' | 'scrub'>,
  grant: OAuthGrant,
  request: GrantRequest,
): Promise<Response> {
  const client = await grant.clientSecret.read(request.signal);

  if (client.kind === 'missing') {
    throw new SecretRefusedError('nixie holds no client secret for this account');
  }

  plan.scrub.add(client.value);

  return plan.network.fetch(request.url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      ...request.token,
      client_id: grant.clientID,
      client_secret: client.value,
    }).toString(),
    redirect: 'manual',
    signal: request.signal,
  });
}

const errorReplySchema = z.object({ error: z.string() });

// The provider's words for a grant, or a client, that it will never accept again.
const ENDED: ReadonlySet<string> = new Set([
  'invalid_grant',
  'invalid_client',
  'unauthorized_client',
]);

function toRenewalRefusal(body: unknown): SecretRefusedError {
  const parsed = errorReplySchema.safeParse(body);

  return parsed.success && ENDED.has(parsed.data.error)
    ? new SecretRefusedError('the account must be signed in again')
    : new SecretRefusedError('the account service did not renew the sign-in', { canClear: true });
}
