import type { SkillRef } from '@heynixie/definitions';
import type { TaskSkillsQuery } from '../types';

export function collectTaskSkillRefs(query: TaskSkillsQuery): readonly SkillRef[] {
  const listed = new Set(query.list);

  return query.inForce?.skills.filter((skill) => listed.has(skill.name)) ?? [];
}
