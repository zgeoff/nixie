import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import type { SkillsScope } from '../state/create-skill-versions.ts';

// What a retirement or a restore keeps of the action that made it.
export function buildStateClear(
  action: Pick<ApplyTx<SkillsScope, NoIntent>['action'], 'id' | 'approvedBy'>,
): { readonly actionID: string; readonly isAsked: boolean } {
  return { actionID: action.id, isAsked: action.approvedBy !== null };
}
