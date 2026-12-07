import type { APIContext } from '../types';
import type { ChallengeFor, RequestedChallengeFor } from './challenge-for';

// The check that a requested challenge binds to. A change in the vault turns into the digest of its
// request, which the vault's own binder keys. Null when a vault check is asked while the vault is off.
export async function bindChallenge(
  context: Pick<APIContext, 'readVaultBinder'>,
  requested: RequestedChallengeFor,
): Promise<ChallengeFor | null> {
  if (requested.kind !== 'vault_write' && requested.kind !== 'locked_answer') {
    return requested;
  }

  const binder = context.readVaultBinder?.() ?? null;

  if (binder === null) {
    return null;
  }

  if (requested.kind === 'locked_answer') {
    // a check on the lock key pair names no entry, so nothing else of the request is bound
    if (requested.op === 'set_up' || requested.op === 'recovery_code') {
      return { kind: 'locked_answer', op: requested.op };
    }

    return {
      kind: 'locked_answer',
      ...(requested.account === undefined ? {} : { account: requested.account }),
      op: requested.op,
      ...(requested.proposalID === undefined ? {} : { proposalID: requested.proposalID }),
      ...(requested.actionHash === undefined ? {} : { actionHash: requested.actionHash }),
      ...(requested.actionID === undefined ? {} : { actionID: requested.actionID }),
      ...(requested.fields === undefined
        ? {}
        : { digest: await binder({ op: 'update', fields: requested.fields }) }),
    };
  }

  return { kind: 'vault_write', op: requested.request.op, digest: await binder(requested.request) };
}
