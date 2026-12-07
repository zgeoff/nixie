import { readActionFreshTap, readFreshTap, readProposal } from '@heynixie/proposals';
import type { APIContext, EntryChallenge } from '../types';
import type { ChallengeFor } from './challenge-for';

type LockedBinding = Extract<ChallengeFor, { kind: 'locked_answer' }>;

// the checks on an account that open the entry's key
const openingOps: ReadonlySet<LockedBinding['op']> = new Set(['reveal', 'unlock', 'update']);

// What a challenge on a locked check returns for the entry that the check names, or null when the
// proposal or the action opens none. Only a check that opens the entry's key gets what opens it:
// any other check on an account gets the entry's own salt alone.
export async function readEntryChallenge(
  context: Pick<APIContext, 'log' | 'readVaultLock'>,
  binding: LockedBinding,
): Promise<EntryChallenge | null> {
  const reader = context.readVaultLock?.() ?? null;

  if (reader === null) {
    return null;
  }

  const db = context.log.writer.db;

  if (binding.op === 'answer' && binding.proposalID !== undefined) {
    const row = await readProposal(db, binding.proposalID);

    const tap = row === null ? null : await readFreshTap(db, row);

    return tap === null ? null : reader.readEntryChallenge(tap.target.subject);
  }

  if (binding.op === 'resume' && binding.actionID !== undefined) {
    const tap = await readActionFreshTap(db, binding.actionID);

    return tap === null ? null : reader.readEntryChallenge(tap.target.subject);
  }

  if (binding.account === undefined) {
    return null;
  }

  return openingOps.has(binding.op)
    ? reader.readEntryChallenge(binding.account)
    : { prfSalt: await reader.readEntrySalt(binding.account), lock: null };
}
