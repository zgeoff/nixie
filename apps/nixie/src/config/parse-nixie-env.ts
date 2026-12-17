import { pick } from '@zgeoff/std';
import type { NixieEnv, NixieEnvSettings } from '../types.ts';
import { nixieEnvSchema } from './nixie-env-schema.ts';

// Parses the settings nixie reads from the environment against its one schema. Every other variable,
// such as PATH, is left out before the parse.
export function parseNixieEnv(env: NixieEnv): NixieEnvSettings {
  return nixieEnvSchema.parse(pick(env, nixieEnvSchema.keyof().options));
}
