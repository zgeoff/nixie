import type { KernelOperationEntry, KernelOpsKit } from '../kernel-parts.ts';
import type { KernelOperations } from '../types.ts';
import { buildAnswerEntry } from './answer/build-answer-entry.ts';
import { buildWithdrawEntry } from './answer/build-withdraw-entry.ts';
import { buildForgetEntry } from './forget/build-forget-entry.ts';
import { buildHoldsEntry } from './holds/build-holds-entry.ts';
import { buildPauseEntry } from './holds/build-pause-entry.ts';
import { buildResumeEntry } from './holds/build-resume-entry.ts';
import { buildActivityEntry } from './reads/build-activity-entry.ts';
import { buildActorsEntry } from './reads/build-actors-entry.ts';
import { buildHealthEntry } from './reads/build-health-entry.ts';
import { buildQuestionsEntry } from './reads/build-questions-entry.ts';
import { buildResultEntry } from './reads/build-result-entry.ts';

// Their names, known before the kernel opens. A record, so a name left out doesn't compile.
const NAMES: Readonly<Record<keyof KernelOperations, true>> = {
  'kernel.answer': true,
  'kernel.withdraw': true,
  'kernel.questions': true,
  'kernel.activity': true,
  'kernel.result': true,
  'kernel.forget': true,
  'kernel.health': true,
  'kernel.actors': true,
  'kernel.pause': true,
  'kernel.resume': true,
  'kernel.holds': true,
};

export const KERNEL_OPERATION_NAMES: readonly string[] = Object.keys(NAMES);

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
    ['kernel.health', buildHealthEntry(kit)],
    ['kernel.actors', buildActorsEntry()],
    ['kernel.pause', buildPauseEntry(kit)],
    ['kernel.resume', buildResumeEntry(kit)],
    ['kernel.holds', buildHoldsEntry(kit)],
  ]);
}
