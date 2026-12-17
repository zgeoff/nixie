import type { ListedSkill, SkillLayer } from '../types.ts';

// The active skills one actor works on, in name order. The assistant sees the owner's skills with
// its own active skill in place of the owner's of the same name; the owner sees the owner's layer.
export function pickSkillView(
  skills: readonly ListedSkill[],
  layer: SkillLayer,
): readonly ListedSkill[] {
  const active = skills.filter((skill) => skill.state === 'active');
  const own = active.filter((skill) => skill.layer === layer);

  if (layer === 'owner') {
    return own.toSorted(compareByName);
  }

  const names = new Set(own.map((skill) => skill.name));

  return [
    ...active.filter((skill) => skill.layer === 'owner' && !names.has(skill.name)),
    ...own,
  ].toSorted(compareByName);
}

function compareByName(left: ListedSkill, right: ListedSkill): number {
  return left.name < right.name ? -1 : 1;
}
