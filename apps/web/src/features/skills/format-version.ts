import type { ListedSkill } from './types.ts';

// The number that the history gives a version. A skill that comes with nixie has no history, so its
// version is a hash of 64 characters, which shows its first 12, as a commit does.
export function formatVersion(skill: Pick<ListedSkill, 'number' | 'version'>): string {
  return skill.number === null ? skill.version.slice(0, 12) : String(skill.number);
}
