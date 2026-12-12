import { defaultOwnerName } from '@heynixie/wire/text';
import { z } from 'zod';

export interface OwnerConfig {
  readonly name: string;
}

export const ownerConfigSchema = z
  .strictObject({
    name: z.string().min(1).default(defaultOwnerName),
  })
  .transform((config): OwnerConfig => ({ name: config.name }));
