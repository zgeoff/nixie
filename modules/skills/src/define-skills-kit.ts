import { defineFeature } from '@heynixie/kernel';
import { SKILL_SHORT_ID_PREFIX } from './constants.ts';
import type { SkillVersions, SkillsTables } from './state/create-skill-versions.ts';

export type SkillsKit = ReturnType<typeof defineSkillsKit>;

// A kit binds to one running host, so each skills() makes its own.
export function defineSkillsKit(versions: Pick<SkillVersions, 'migrations'>) {
  return defineFeature<SkillsTables>()({
    name: 'skills',
    subjects: {
      skill: { shortIDPrefix: SKILL_SHORT_ID_PREFIX, forget: 'plain' },

      // Its events hold no words, so there is nothing to erase.
      switch: { shortIDPrefix: 'sks', forget: 'never' },
    },
    migrations: [...versions.migrations],
  });
}
