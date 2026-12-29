import type { HeldSkills } from './create-held-skills.ts';

export function isSkillChangeCurrent(
  held: HeldSkills,
  name: string,
  changeID: string | undefined,
): boolean {
  return (
    changeID === undefined ||
    held
      .listWithChanges()
      .some((entry) => entry.skill.name === name && entry.changes.at(-1)?.changeID === changeID)
  );
}
