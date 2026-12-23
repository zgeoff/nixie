import { readSettings } from '@heynixie/environment';
import type { SettingsRead } from '@heynixie/environment';
import type { NixieEnv, NixieEnvSettings } from '../types.ts';
import { nixieEnvSchema } from './nixie-env-schema.ts';

// The settings of every nixie command, from the environment. A name nixie doesn't know refuses, so
// a misspelt one never leaves its setting at the default unnoticed.
export function readNixieSettings(env: NixieEnv): SettingsRead<NixieEnvSettings> {
  return readSettings({
    env,
    prefix: 'NIXIE_',
    schema: nixieEnvSchema,
    elsewhere: {
      NIXIE_BACKUP_DATA_PASSWORD: 'it belongs to the backup job, and nixie must not hold it',
      NIXIE_BACKUP_KEY_PASSWORD: 'it belongs to the backup job, and nixie must not hold it',
    },
  });
}
