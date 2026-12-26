import type { OutputOf } from '@heynixie/contract';

export type ListedSkill = OutputOf<'skills.list'>['skills'][number];

export type OpenedSkill = OutputOf<'skills.open'>;

// A skill that somebody wrote, and not one that comes with nixie.
export type WrittenSkill = OpenedSkill & { readonly skillID: string };

export type SkillFile = OpenedSkill['contents'][number];

export type SkillChange = OpenedSkill['history'][number];

export type SkillNotice = OutputOf<'skills.notices'>[number];
