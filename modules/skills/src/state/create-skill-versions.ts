import type { VersionsTables } from '@heynixie/versions';
import { versioned } from '@heynixie/versions';
import { skillBodySchema } from '../schema/skill-body-schema.ts';

export type SkillsTables = VersionsTables<'skills', 'skill'>;

export interface SkillsScope {
  readonly name: 'skills';
  readonly tables: SkillsTables;
  readonly subjects: 'skills.skill';
}

export type SkillVersions = ReturnType<typeof createSkillVersions>;

// Each skill of each layer as one versioned item, whose body holds every file. A change names the
// version it read; nothing about a skill is undone, only written again or retired.
export function createSkillVersions() {
  return versioned<SkillsTables>()({
    owner: 'skills',
    type: 'skill',
    body: skillBodySchema,
    undo: false,
  });
}
