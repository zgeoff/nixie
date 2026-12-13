import type { ParsedSkill } from '@heynixie/definitions';
import type { Definitions } from '@heynixie/log/records';

export type SkillWritePlan =
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'ready';
      readonly skill: ParsedSkill;
      readonly baseHash: string | null;
      readonly definitions: Definitions;
    };
