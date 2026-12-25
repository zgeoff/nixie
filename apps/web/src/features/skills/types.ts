import type { OutputOf } from '@heynixie/contract';

export type ListedSkill = OutputOf<'skills.list'>['skills'][number];

export type OpenedSkill = OutputOf<'skills.open'>;

export type SkillFile = OpenedSkill['contents'][number];

export type SkillChange = OpenedSkill['history'][number];

export type SkillNotice = OutputOf<'skills.notices'>[number];
