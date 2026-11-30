import type { OwnerPronouns } from '@heynixie/memory';
import { defaultOwnerPronouns } from '@heynixie/memory';
import { defaultOwnerName } from '@heynixie/wire/text';
import { z } from 'zod';

export interface OwnerConfig {
  readonly name: string;
  readonly pronouns: OwnerPronouns;
}

export const ownerConfigSchema = z
  .strictObject({
    name: z.string().min(1).default(defaultOwnerName),
    pronouns: z
      .strictObject({ they: z.string().min(1), their: z.string().min(1) })
      .default(defaultOwnerPronouns),
  })
  .transform((config): OwnerConfig => ({ name: config.name, pronouns: config.pronouns }));
