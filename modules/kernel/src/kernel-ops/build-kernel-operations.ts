import type { KernelOperationEntry, KernelOpsKit } from '../kernel-parts.ts';
import { buildAnswerEntry } from './answer/build-answer-entry.ts';
import { buildMarkSeenEntry } from './answer/build-mark-seen-entry.ts';
import { buildWithdrawEntry } from './answer/build-withdraw-entry.ts';
import { buildForgetEntry } from './forget/build-forget-entry.ts';
import { buildPauseEntry } from './holds/build-pause-entry.ts';
import { buildResumeEntry } from './holds/build-resume-entry.ts';
import { buildActivityEntry } from './reads/build-activity-entry.ts';
import { buildActorsEntry } from './reads/build-actors-entry.ts';
import { buildListProposalsEntry } from './reads/build-list-proposals-entry.ts';
import { buildQuestionsEntry } from './reads/build-questions-entry.ts';
import { buildResultEntry } from './reads/build-result-entry.ts';
import { buildStatusEntry } from './reads/build-status-entry.ts';

// The kernel's own operations, each named kernel.<action>. Start installs every entry it returns.
export function buildKernelOperations(
  kit: KernelOpsKit,
): ReadonlyMap<`kernel.${string}`, KernelOperationEntry> {
  return new Map([
    ['kernel.answer', buildAnswerEntry(kit)],
    ['kernel.withdraw', buildWithdrawEntry(kit)],
    ['kernel.mark-seen', buildMarkSeenEntry(kit)],
    ['kernel.questions', buildQuestionsEntry(kit)],
    ['kernel.list-proposals', buildListProposalsEntry(kit)],
    ['kernel.activity', buildActivityEntry(kit)],
    ['kernel.result', buildResultEntry(kit)],
    ['kernel.forget', buildForgetEntry(kit)],
    ['kernel.actors', buildActorsEntry(kit)],
    ['kernel.pause', buildPauseEntry(kit)],
    ['kernel.resume', buildResumeEntry(kit)],
    ['kernel.status', buildStatusEntry(kit)],
  ]);
}
