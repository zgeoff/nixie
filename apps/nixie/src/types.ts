import type { z } from 'zod';
import type { nixieEnvSchema } from './config/nixie-env-schema.ts';

export type NixieEnv = Readonly<Record<string, string | undefined>>;

export type NixieEnvSettings = z.output<typeof nixieEnvSchema>;
