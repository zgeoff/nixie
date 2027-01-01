import { readSettings } from '@heynixie/environment';
import type { SettingsRead } from '@heynixie/environment';
import type { NixieEnv, NixieEnvSettings } from '../types.ts';
import { nixieEnvSchema } from './nixie-env-schema.ts';
import { REFUSED_SETTINGS, RETIRED_SETTINGS } from './retired-settings.ts';

// The settings of every nixie command, from the environment.
export function readNixieSettings(env: NixieEnv): SettingsRead<NixieEnvSettings> {
  const read = readSettings({
    env,
    prefix: 'NIXIE_',
    schema: nixieEnvSchema,
    elsewhere: RETIRED_SETTINGS,
  });

  const stopping = read.unknownKeys.filter((unknown) => REFUSED_SETTINGS.has(unknown.key));

  if (stopping.length === 0) {
    return read;
  }

  return {
    kind: 'refused',
    lines: [
      ...(read.kind === 'refused' ? read.lines : []),
      ...stopping.map((unknown) => `refused bad-setting: ${unknown.key} ${String(unknown.hint)}`),
    ],
    settings: read.settings,
    unknownKeys: read.unknownKeys.filter((unknown) => !REFUSED_SETTINGS.has(unknown.key)),
  };
}
