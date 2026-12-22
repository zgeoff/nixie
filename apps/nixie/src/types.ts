import type { SandboxesOptions } from '@heynixie/sandboxes';
import type { z } from 'zod';
import type { nixieEnvSchema } from './config/nixie-env-schema.ts';

export type NixieEnv = Readonly<Record<string, string | undefined>>;

// The one runtime that nixie's sandboxes run on, or a late one while its host is down.
export type NixieRuntime = SandboxesOptions['runtime'];

export type NixieEnvSettings = z.output<typeof nixieEnvSchema>;
