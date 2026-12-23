import type { ActionResult } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';

export interface RestoredHost {
  // The ID of the copy the store was restored from, until you resume nixie.
  readonly restoredFrom: string | null;

  // Runs devices.sign-out-all as the host, under the key.
  readonly signOutAll: (once: string) => Promise<Pick<ActionResult, 'kind'>>;
}

export type EndedSessions =
  | { readonly kind: 'ended' }
  | { readonly kind: 'refused'; readonly reason: 'sessions'; readonly detail: string };

// Ends every session and code that a restore brought back, once for each restored copy, so a device
// that signs in after it stays. Call it before anything answers a request, and stop the start on a
// refusal.
export async function endRestoredSessions(host: RestoredHost): Promise<EndedSessions> {
  if (host.restoredFrom === null) {
    return { kind: 'ended' };
  }

  const signedOut = await host.signOutAll(`restored/${host.restoredFrom}`);

  return match(signedOut.kind)
    .with('done', () => ({ kind: 'ended' as const }))
    .with(
      P.union(
        'refused',
        'denied',
        'rejected',
        'asked',
        'withdrawn',
        'expired',
        'sending',
        'sent',
        'invalid',
        'unreachable',
        'revoked',
        'failed',
        'stopped',
        'diverged',
      ),
      (kind) => ({
        kind: 'refused' as const,
        reason: 'sessions' as const,
        detail: `the store was restored from a backup, and signing every device out ended ${kind}, so a device you signed out since could still get in; start nixie again. If it refuses again, back the store up with nixie backup and restore that backup, which signs every device out afresh`,
      }),
    )
    .exhaustive();
}
