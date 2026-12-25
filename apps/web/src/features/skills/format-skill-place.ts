import { match } from 'ts-pattern';
import type { ListedSkill } from './types.ts';

// Whose skill it is, and what becomes of it now, in words for a list or a heading.
export function formatSkillPlace(skill: Pick<ListedSkill, 'layer' | 'state'>): string {
  const owner = match(skill.layer)
    .with('yours', () => 'Yours')
    .with('assistant', () => "The assistant's")
    .with('included', () => 'Comes with nixie')
    .exhaustive();

  return match(skill.state)
    .with('in-force', () => owner)
    .with('stood-in-for', () => `${owner} · The assistant's skill of this name stands in for it`)
    .with('retired', () => `${owner} · Retired`)
    .exhaustive();
}
