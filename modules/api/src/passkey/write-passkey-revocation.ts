import { withWriteTransaction } from '@heynixie/log/records';
import type { APIContext, APITables, Identity } from '../types';
import { buildInputHash } from '../utils/build-input-hash';
import { probeLiveIdentity } from '../utils/probe-live-identity';
import { readClientAction } from '../utils/read-client-action';
import { writeClientAction } from '../utils/write-client-action';
import type { Assertion } from './challenge-for';
import { checkPasskey } from './check-passkey';
import type { PasskeyVerdict } from './create-passkey-check';
import { probePasskeyNeeded } from './probe-passkey-needed';
import { releasePasskeyGuards } from './release-passkey-guards';
import { toRevocationVerdict } from './to-revocation-verdict';
import { updatePasskeyRevoked } from './update-passkey-revoked';

interface RevocationRequest {
  readonly clientActionID: string;
  readonly passkeyID: string;
  readonly assertion: Assertion | undefined;
}

type FailedVerdict = Extract<PasskeyVerdict, { error: string }>;

export type PasskeyRevocationResult =
  | { readonly status: 'revoked'; readonly revokedAt: number }
  | { readonly status: 'failed'; readonly verdict: FailedVerdict }
  | { readonly status: 'passkey_required' }
  | { readonly status: 'needed' }
  | { readonly status: 'not_found' }
  | { readonly status: 'reused' }
  | { readonly status: 'unauthorized' };

const procedure = 'passkeys.revoke';

// A client revoke takes an assertion on a revoke challenge from any live passkey, the one being
// revoked included, and no open window covers it. A refused check or guard stores nothing, so a retry
// runs again. What the guards release runs once the revoke commits.
export async function writePasskeyRevocation(
  context: APIContext,
  caller: Identity,
  request: RevocationRequest,
): Promise<PasskeyRevocationResult> {
  const after: { settle: () => Promise<void> } = { settle: () => Promise.resolve() };

  const result = await withWriteTransaction(
    context.log.writer,
    async (tx): Promise<PasskeyRevocationResult> => {
      if (!(await probeLiveIdentity(tx, context, caller.identityID))) {
        return { status: 'unauthorized' };
      }

      const inputHash = buildInputHash({ passkeyID: request.passkeyID });

      const earlier = await readClientAction(tx, request.clientActionID);

      if (earlier !== null) {
        return earlier.procedure === procedure &&
          earlier.identityID === caller.identityID &&
          earlier.inputHash === inputHash
          ? { status: 'revoked', revokedAt: Number(earlier.result['revokedAt']) }
          : { status: 'reused' };
      }

      const target = await tx
        .$extendTables<APITables>()
        .selectFrom('passkeys')
        .select('revoked_at')
        .where('passkey_id', '=', request.passkeyID)
        .executeTakeFirst();

      if (target === undefined) {
        return { status: 'not_found' };
      }

      const isNeeded = await probePasskeyNeeded(context, tx, request.passkeyID);

      if (isNeeded) {
        return { status: 'needed' };
      }

      const outcome = await checkPasskey(context, tx, {
        caller,
        binding: { kind: 'revoke', passkeyID: request.passkeyID },
        assertion: request.assertion,
      });

      if ('error' in outcome) {
        return outcome.error === 'PASSKEY_REQUIRED'
          ? { status: 'passkey_required' }
          : { status: 'failed', verdict: toRevocationVerdict(outcome) };
      }

      after.settle = await releasePasskeyGuards(context, tx, request.passkeyID);

      const revokedAt = await updatePasskeyRevoked(tx, context, {
        passkeyID: request.passkeyID,
        revokedBy: caller.identityID,
      });

      await writeClientAction(tx, {
        clientActionID: request.clientActionID,
        procedure,
        identityID: caller.identityID,
        inputHash,
        result: { revokedAt },
        recordedAt: context.clock.now(),
      });

      return { status: 'revoked', revokedAt };
    },
  );

  if (result.status === 'revoked') {
    await after.settle();
  }

  return result;
}
