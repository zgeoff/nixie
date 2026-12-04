import { buildDurationSchema } from '@heynixie/clock';
import { vaultGroupNameSchema } from '@heynixie/contract';
import { z } from 'zod';

// The `vault` section of the deployment config. Without it nixie has no vault. Each duration takes
// the text that parseDuration reads, such as 7d.
export const vaultConfigSchema = z.strictObject({
  // the group that a deployment starts with, and the one a sign-up with no group lands in
  default_group: vaultGroupNameSchema.default('default'),

  // how long a pending entry waits with no sign-in before a notice counts it
  pending_notice_after: buildDurationSchema('7d'),

  // how many page dumps of a failed fill nixie keeps
  dumps_kept: z.int().min(1).default(50),
});

export type VaultConfig = z.output<typeof vaultConfigSchema>;
