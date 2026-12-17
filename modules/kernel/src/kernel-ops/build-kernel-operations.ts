import type { KernelOperationEntry, KernelOpsKit } from '../kernel-parts.ts';
import { buildAnswerEntry } from './answer/build-answer-entry.ts';
import { buildForgetEntry } from './forget/build-forget-entry.ts';
import { buildActivityEntry } from './reads/build-activity-entry.ts';
import { buildActorsEntry } from './reads/build-actors-entry.ts';
import { buildQuestionsEntry } from './reads/build-questions-entry.ts';

// The kernel's own operations, each named kernel.<action>. Start installs every entry it returns.
export function buildKernelOperations(
  kit: KernelOpsKit,
): ReadonlyMap<`kernel.${string}`, KernelOperationEntry> {
  return new Map([
    ['kernel.answer', buildAnswerEntry(kit)],
    ['kernel.questions', buildQuestionsEntry(kit)],
    ['kernel.activity', buildActivityEntry(kit)],
    ['kernel.forget', buildForgetEntry(kit)],
    ['kernel.actors', buildActorsEntry()],
  ]);
}
