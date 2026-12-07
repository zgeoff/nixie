import { readActionFreshTap, readFreshTap, readProposal } from '@heynixie/proposals';
import type { APIContext } from '../types';
import type { ChallengeFor } from './challenge-for';
import type { EntryChallenge } from './types';

type LockedBinding = Extract<ChallengeFor, { kind: 'locked_answer' }>;

// the checks on an account that open the entry's key
const openingOps: ReadonlySet<LockedBinding['op']> = new Set(['reveal', 'unlock', 'update']);

// What a challenge on a locked check returns for the entry that the check names, or null when the
// check opens no entry's key: a proposal or an action that opens none, and a forget, whose tap only
// confirms it.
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

  if (binding.account === undefined || !openingOps.has(binding.op)) {
    return null;
  }

  return reader.readEntryChallenge(binding.account);
}
