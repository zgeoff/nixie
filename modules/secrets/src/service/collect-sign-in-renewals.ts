import type { RenewedAt, SecretRef } from '../stored/types.ts';
import { buildRenewalDueAtMs } from '../use/build-renewal-due-at-ms.ts';
import type { SecretOptions } from './attach-use.ts';
import type { SitesRead } from './own-sites.ts';

// A renewal that failed with no word from the provider that it ended, tried again from retryAtMs.
export interface RenewalRetry {
  readonly failures: number;
  readonly retryAtMs: number;
}

export interface RenewalFacts {
  readonly kept: readonly RenewedAt[];
  readonly sites: ReadonlyMap<string, SitesRead>;

  // each feature's options, by the start of the refs it holds
  readonly holderOf?: (ref: string) => string;
  readonly holders: ReadonlyMap<string, SecretOptions>;
  readonly retries: ReadonlyMap<string, RenewalRetry>;

  // Those that keep failing. Each is tried again after its pause, so nixie learns when it works.
  readonly failing: ReadonlySet<string>;
  readonly nowMs: number;
}

interface DueSignIn {
  readonly ref: SecretRef;
  readonly options: SecretOptions;
}

export interface SignInRenewals {
  readonly due: readonly DueSignIn[];

  // The earliest time a sign-in is due, those due now included, or null when none is kept.
  readonly nextAtMs: number | null;
}

// Each kept sign-in that is due by the time it was last renewed, though nobody uses it. One that
// ended, one whose sites nixie can't read, and one whose feature is gone are left alone.
export function collectSignInRenewals(facts: RenewalFacts): SignInRenewals {
  const due: DueSignIn[] = [];
  let nextAtMs: number | null = null;

  for (const kept of facts.kept) {
    const options = facts.holders.get(
      facts.holderOf?.(kept.ref) ?? kept.ref.slice(0, kept.ref.lastIndexOf('/') + 1),
    );

    if (kept.isEnded || options === undefined || !hasSignIn(facts.sites.get(kept.ref), options)) {
      continue;
    }

    const renewalAtMs = facts.failing.has(kept.ref)
      ? 0
      : buildRenewalDueAtMs({
          gotAtMs: kept.renewedAtMs,
          endsAtMs: Number.POSITIVE_INFINITY,
        });

    const dueAtMs = Math.max(renewalAtMs, facts.retries.get(kept.ref)?.retryAtMs ?? renewalAtMs);

    nextAtMs = Math.min(nextAtMs ?? dueAtMs, dueAtMs);

    if (dueAtMs <= facts.nowMs) {
      due.push({ ref: kept.ref, options });
    }
  }

  return { due, nextAtMs };
}

function hasSignIn(own: SitesRead | undefined, options: SecretOptions): boolean {
  if (own?.kind === 'lost') {
    return false;
  }

  return (
    (own?.kind === 'own' ? own.signIn : undefined) !== undefined || options.signIn !== undefined
  );
}
