import type { Clock } from '@heynixie/kernel';
import { z } from 'zod';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretRead, SecretScrub } from '../types.ts';
import { buildRenewalDueAtMs } from './build-renewal-due-at-ms.ts';
import type { RequestsInFlight } from './create-requests-in-flight.ts';
import { GrantFailureError } from './grant-failure-error.ts';
import { sendGrant } from './send-grant.ts';
import type { GrantReply } from './send-grant.ts';
import { sendLostRevoke } from './send-lost-revoke.ts';
import type { OAuthGrant, SignInTrouble } from './types.ts';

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

  // Forgets the live token and what a running renewal brings, once the value or the sign-in changed.
  readonly leave: (ref: string) => void;

  // null while renewals work, and after a restart until one fails.
  readonly getTrouble: (ref: string) => SignInTrouble | null;
}

export interface TokenRenewalPlan {
  readonly clock: Clock;
  readonly scrub: SecretScrub;
  readonly requests: RequestsInFlight;
}

// What waits for a renewal. A request got past its own pass before it asked.
type RenewedFor = 'nobody' | 'request';

interface LiveToken {
  readonly value: string;
  readonly gotAtMs: number;
  readonly endsAtMs: number;
}

interface CountedTrouble extends SignInTrouble {
  readonly countedAtMs: number;
  readonly failures: number;
}

// The failures in a row, and the time between two that count, after which a sign-in is failing.
const FAILURES_TO_SAY = 3;
const FAILURE_GAP_MS = 30_000;
const DEFAULT_LASTS_SECONDS = 3600;

// A token may work past the end that its provider gave, or past what a corrected clock says.
const FORGET_AFTER_MS = 24 * 60 * 60_000;
const ENDED_TEXT = 'the account must be signed in again';

const tokenReplySchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive().optional(),
});

// Renews each grant once however many requests wait for it. The short-lived token stays in memory,
// and a new refresh token is stored before the token it came with is used.
export function createTokenRenewals(plan: TokenRenewalPlan): TokenRenewals {
  const live = new Map<string, LiveToken>();
  const renewing = new Map<string, Promise<LiveToken | null>>();

  // Which renewal is a sign-in's present one, because one that was left may still be ending.
  const runs = new Map<string, symbol>();
  const troubles = new Map<string, CountedTrouble>();

  // When each token that the scrub knows ends, or Infinity for a stored one and when no provider said.
  const endings = new Map<string, number>();

  // An ended token opens nothing, and the scrub's patterns for a long one take most of a megabyte.
  const dropEnded = (nowMs: number): void => {
    for (const [value, endsAtMs] of endings) {
      if (endsAtMs + FORGET_AFTER_MS <= nowMs) {
        endings.delete(value);
        plan.scrub.remove(value);
      }
    }
  };

  // It has a use of its own, so a request that gives up never cuts the renewal others wait for.
  const runRenewal = async (
    ref: string,
    grant: OAuthGrant,
    waiting: RenewedFor,
  ): Promise<LiveToken | null> => {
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
        work: 'secrets.renew',
        url: grant.tokenURL,
        runsWhileHeld: waiting === 'request',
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

      const value = tokens.data.access_token;
      const next = tokens.data.refresh_token;
      const lastsSeconds = tokens.data.expires_in;
      const gotAtMs = plan.clock.now();
      const endsAtMs = gotAtMs + (lastsSeconds ?? DEFAULT_LASTS_SECONDS) * 1000;

      plan.scrub.add(value, { sameAs: stored.value });

      // two sign-ins may get one token, so the later end counts
      const saidEndMs = lastsSeconds === undefined ? Infinity : endsAtMs;

      endings.set(value, Math.max(endings.get(value) ?? 0, saidEndMs));

      // a provider may give one token as both, and the stored one stays known
      endings.set(stored.value, Infinity);

      if (next !== undefined) {
        endings.set(next, Infinity);
      }

      dropEnded(gotAtMs);

      if (next === undefined || next === stored.value) {
        const isMarked = await grant.slot.mark(stored.version, { isUnsure: false, isEnded: false });

        if (!isMarked) {
          return null;
        }
      } else {
        plan.scrub.add(next, { sameAs: stored.value });

        const written = await grant.slot.write(next, stored.version);

        // A removal took the sign-in while the provider answered. Nothing will ever send the token, so
        // the provider is told that it can go.
        if (written === 'missing') {
          await sendLostRevoke(plan, grant, {
            token: next,
            runsWhileHeld: false,
            signal: use.signal,
            readIsShared: grant.readIsShared,
          });
        }

        if (written !== 'saved') {
          return null;
        }
      }

      // A removal that landed while the provider answered.
      use.signal.throwIfAborted();

      const token = { value, gotAtMs, endsAtMs };

      live.set(ref, token);

      return token;
    } finally {
      use.end();
    }
  };

  // Counts a failure that came a while after the last one counted, so requests that fail together
  // count once. The third says that the sign-in is failing, and so does each later one, in case the
  // store couldn't take it.
  const noteTrouble = async (
    ref: string,
    grant: OAuthGrant,
    reason: SignInTrouble['reason'],
  ): Promise<void> => {
    const nowMs = plan.clock.now();
    const before = troubles.get(ref);
    const isCounted = before === undefined || nowMs - before.countedAtMs >= FAILURE_GAP_MS;

    const trouble = {
      sinceMs: before?.sinceMs ?? nowMs,
      reason,
      countedAtMs: isCounted ? nowMs : before.countedAtMs,
      failures: (before?.failures ?? 0) + (isCounted ? 1 : 0),
    };

    troubles.set(ref, trouble);

    if (trouble.failures >= FAILURES_TO_SAY) {
      await grant.noteFailing(reason).catch(() => null);
    }
  };

  const runAlone = async (
    ref: string,
    grant: OAuthGrant,
    waiting: RenewedFor,
    run: symbol,
  ): Promise<LiveToken | null> => {
    try {
      const renewed = await runRenewal(ref, grant, waiting);

      troubles.delete(ref);

      return renewed;
    } catch (error) {
      if (error instanceof GrantFailureError) {
        await noteTrouble(ref, grant, error.trouble);
      } else if (error instanceof SecretRefusedError && error.why === 'ended') {
        troubles.delete(ref);
      }

      throw error;
    } finally {
      if (runs.get(ref) === run) {
        renewing.delete(ref);
      }
    }
  };

  const startRenewal = (
    ref: string,
    grant: OAuthGrant,
    waiting: RenewedFor,
  ): Promise<LiveToken | null> => {
    const running = renewing.get(ref);

    if (running !== undefined) {
      return running;
    }

    const run = Symbol('renewal');

    runs.set(ref, run);

    const started = runAlone(ref, grant, waiting, run);

    renewing.set(ref, started);

    return started;
  };

  const readFresh = async (ref: string, grant: OAuthGrant): Promise<SecretRead> => {
    const renewed = await startRenewal(ref, grant, 'request');

    if (renewed === null) {
      return { kind: 'missing' };
    }

    return { kind: 'present', value: renewed.value };
  };

  const findLive = (ref: string): LiveToken | null => {
    const held = live.get(ref);

    return held === undefined || isRenewalDue(held, plan.clock.now()) ? null : held;
  };

  // Asked once the token is in hand, because a forget of the stored secret erases it in the store
  // alone, also while a renewal that others wait for is ending.
  const readKept = async (
    ref: string,
    grant: OAuthGrant,
    read: SecretRead,
  ): Promise<SecretRead> => {
    const stored = await grant.slot.read();

    if (stored.kind === 'missing') {
      live.delete(ref);

      return { kind: 'missing' };
    }

    return read;
  };

  return {
    read: async (ref, grant) => {
      const held = findLive(ref);

      const read: SecretRead =
        held === null ? await readFresh(ref, grant) : { kind: 'present', value: held.value };

      return readKept(ref, grant, read);
    },
    readAfterRefusal: async (ref, grant, refused) => {
      const held = findLive(ref);

      if (held !== null && held.value !== refused) {
        return readKept(ref, grant, { kind: 'present', value: held.value });
      }

      live.delete(ref);

      const read = await readFresh(ref, grant);

      return readKept(ref, grant, read);
    },
    renew: async (ref, grant) => {
      live.delete(ref);

      await startRenewal(ref, grant, 'nobody');
    },
    leave: (ref) => {
      live.delete(ref);
      renewing.delete(ref);
      troubles.delete(ref);
    },
    getTrouble: (ref) => {
      const trouble = troubles.get(ref);

      return trouble === undefined ? null : { sinceMs: trouble.sinceMs, reason: trouble.reason };
    },
  };
}

async function writeSent(grant: OAuthGrant, version: number): Promise<void> {
  const isMarked = await grant.slot.mark(version, { isUnsure: true, isEnded: false });

  if (!isMarked) {
    throw new SecretRefusedError('the account changed as nixie was about to renew it');
  }
}

// OAuth names the error in a string. Some providers put it in an object's code.
const errorObjectSchema = z.object({ code: z.string() });

const errorReplySchema = z.object({
  error: z.string().or(errorObjectSchema),
});

// The provider's words for a grant that it will never accept again. What it says of the client may
// pass with a new client secret, so that ends no sign-in.
const ENDED: ReadonlySet<string> = new Set([
  'invalid_grant',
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
