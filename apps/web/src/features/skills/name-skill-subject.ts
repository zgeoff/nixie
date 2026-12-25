import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// A skill by its name, retired ones included, or null for one that is forgotten.
export async function nameSkillSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  const listed = await read('skills.list', {});

  const skill = listed.skills.find((candidate) => candidate.skillID === subject.id);

  return skill === undefined ? null : `the skill “${skill.name}”`;
}
