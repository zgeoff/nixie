import { SecretRefusedError } from '../secret-refused-error.ts';
import { sendGrant } from './send-grant.ts';
import type { GrantPlan } from './send-grant.ts';
import type { GrantSite } from './types.ts';

interface LostToken {
  readonly token: string;
  readonly runsWhileHeld: boolean;
  readonly signal: AbortSignal;

  // Whether a kept sign-in uses the same grant, which this would end too.
  readonly readIsShared: () => Promise<boolean>;
}

// Tells the provider to end a token that nixie got and won't keep. Nobody waits for what it says. It
// looks for a sign-in that shares the grant last of all, because one may be kept while the way to
// the provider opens.
export async function sendLostRevoke(
  plan: GrantPlan,
  grant: GrantSite,
  lost: LostToken,
): Promise<void> {
  if (grant.revokeURL === undefined) {
    return;
  }

  await sendGrant(plan, grant, {
    work: 'secrets.revoke',
    url: grant.revokeURL,
    token: { token: lost.token },
    runsWhileHeld: lost.runsWhileHeld,
    signal: lost.signal,
    beforeSend: async () => {
      const isShared = await lost.readIsShared();

      if (isShared) {
        throw new SecretRefusedError('another sign-in uses the same grant');
      }
    },
  }).catch(() => null);
}
