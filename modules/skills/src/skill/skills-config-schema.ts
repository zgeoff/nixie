import { z } from 'zod';

export interface SkillsConfig {
  readonly catalogShare: number;

  // how long the checker may take to review a skill before the review fails
  readonly checkerTimeoutMs: number;
}

export const skillsConfigSchema = z
  .strictObject({
    catalog_share: z.number().positive().max(0.5).default(0.02),

    // A live check took about 9 s, so 20 s keeps a slow check inside the timeout.
    checker_timeout_ms: z.int().positive().default(20_000),
  })
  .transform((config): SkillsConfig => ({
    catalogShare: config.catalog_share,
    checkerTimeoutMs: config.checker_timeout_ms,
  }));
