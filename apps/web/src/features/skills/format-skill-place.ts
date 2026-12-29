import type { ListedSkill } from './types.ts';

export function formatSkillPlace(skill: Pick<ListedSkill, 'skillID' | 'state'>): string | null {
  if (skill.skillID === null) {
    return 'Comes with nixie';
  }

  return skill.state === 'retired' ? 'Retired' : null;
}
