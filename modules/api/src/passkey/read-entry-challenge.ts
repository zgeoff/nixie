import { readActionFreshTap, readFreshTap, readProposal } from '@heynixie/proposals';
import type { APIContext, EntryChallenge } from '../types';
import type { ChallengeFor } from './challenge-for';

type LockedBinding = Extract<ChallengeFor, { kind: 'locked_answer' }>;

// What a challenge on a locked check returns for the entry that the check opens. An answer or a
// resume finds that entry through the check that a feature added for the proposal or the action,
// and null means the proposal or the action opens none.
export async function readEntryChallenge(
  context: Pick<APIContext, 'log' | 'readVaultLock'>,
  binding: LockedBinding,
): Promise<EntryChallenge | null> {
  const reader = context.readVaultLock?.() ?? null;

  if (reader === null) {
    return null;
  }

  const salter = reader.readEntryChallenge;
  const db = context.log.writer.db;

  if (binding.op === 'answer' && binding.proposalID !== undefined) {
    const row = await readProposal(db, binding.proposalID);

    const tap = row === null ? null : await readFreshTap(db, row);

    return tap === null ? null : salter(tap.target.subject);
  }

  if (binding.op === 'resume' && binding.actionID !== undefined) {
    const tap = await readActionFreshTap(db, binding.actionID);

    return tap === null ? null : salter(tap.target.subject);
  }

  return binding.account === undefined ? null : salter(binding.account);
}
