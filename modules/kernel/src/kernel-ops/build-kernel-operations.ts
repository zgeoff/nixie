import type { KernelOperationEntry, KernelOpsKit } from '../kernel-parts.ts';
import type { KernelOperations } from '../types.ts';
import { ANSWER_CONTENT, buildAnswerEntry } from './answer/build-answer-entry.ts';
import { buildWithdrawEntry } from './answer/build-withdraw-entry.ts';
import { buildForgetEntry } from './forget/build-forget-entry.ts';
import { buildPauseEntry } from './holds/build-pause-entry.ts';
import { buildResumeEntry } from './holds/build-resume-entry.ts';
import { buildActivityEntry } from './reads/build-activity-entry.ts';
import { buildActorsEntry } from './reads/build-actors-entry.ts';
import { buildQuestionsEntry } from './reads/build-questions-entry.ts';
import { buildResultEntry } from './reads/build-result-entry.ts';
import { buildStatusEntry } from './reads/build-status-entry.ts';

interface KernelOperationFacts {
  // The fields that hold free text, or null for none marked.
  readonly content: readonly string[] | null;
}

// What is known of each before the kernel opens. A record, so a name left out doesn't compile.
export const KERNEL_OPERATIONS: Readonly<Record<keyof KernelOperations, KernelOperationFacts>> = {
  'kernel.answer': { content: ANSWER_CONTENT },
  'kernel.withdraw': { content: null },
  'kernel.questions': { content: null },
  'kernel.activity': { content: null },
  'kernel.result': { content: null },
  'kernel.forget': { content: null },
  'kernel.status': { content: null },
  'kernel.actors': { content: null },
  'kernel.pause': { content: null },
  'kernel.resume': { content: null },
};

export const KERNEL_OPERATION_NAMES: readonly string[] = Object.keys(KERNEL_OPERATIONS);

// The kernel's own operations, each named kernel.<action>. Start installs every entry it returns.
export function buildKernelOperations(
  kit: KernelOpsKit,
): ReadonlyMap<`kernel.${string}`, KernelOperationEntry> {
  return new Map([
    ['kernel.answer', buildAnswerEntry(kit)],
    ['kernel.withdraw', buildWithdrawEntry(kit)],
    ['kernel.questions', buildQuestionsEntry(kit)],
    ['kernel.activity', buildActivityEntry(kit)],
    ['kernel.result', buildResultEntry(kit)],
    ['kernel.forget', buildForgetEntry(kit)],
    ['kernel.status', buildStatusEntry(kit)],
    ['kernel.actors', buildActorsEntry()],
    ['kernel.pause', buildPauseEntry(kit)],
    ['kernel.resume', buildResumeEntry(kit)],
  ]);
}
