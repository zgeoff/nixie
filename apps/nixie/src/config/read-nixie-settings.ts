import { readSettings } from '@heynixie/environment';
import type { SettingsRead } from '@heynixie/environment';
import type { NixieEnv, NixieEnvSettings } from '../types.ts';
import { nixieEnvSchema } from './nixie-env-schema.ts';

// The settings of every nixie command, from the environment.
export function readNixieSettings(env: NixieEnv): SettingsRead<NixieEnvSettings> {
  return readSettings({
    env,
    prefix: 'NIXIE_',
    schema: nixieEnvSchema,
    elsewhere: {},
  });
}
