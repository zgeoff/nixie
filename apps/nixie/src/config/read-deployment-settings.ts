import type { SettingsRead } from '@heynixie/environment';
import type { MountedFiles } from '../start/types.ts';
import type { NixieEnv, NixieEnvSettings } from '../types.ts';
import { parseConfigFile } from './parse-config-file.ts';
import type { ConfigFile } from './parse-config-file.ts';
import { readNixieSettings } from './read-nixie-settings.ts';

// The settings of every nixie command, from the settings file that NIXIE_CONFIG_PATH names and from
// the environment. The file wins, because an image and a recipe set their defaults as variables.
export async function readDeploymentSettings(
  env: NixieEnv,
  readText: MountedFiles['readText'],
): Promise<SettingsRead<NixieEnvSettings>> {
  const file = await readConfigFile(env['NIXIE_CONFIG_PATH'] ?? '', readText);

  const read = readNixieSettings({ ...env, ...file.given });

  if (file.refusals.length === 0) {
    return read;
  }

  const lines = read.kind === 'refused' ? read.lines : [];

  return { kind: 'refused', lines: [...file.refusals, ...lines], settings: read.settings };
}

async function readConfigFile(
  path: string,
  readText: MountedFiles['readText'],
): Promise<ConfigFile> {
  if (path === '') {
    return { given: {}, refusals: [] };
  }

  let text: string;

  try {
    text = await readText(path);
  } catch {
    return {
      given: {},
      refusals: [
        `refused bad-config: nixie can't read ${path}, which NIXIE_CONFIG_PATH names; put the settings file there, and let nixie's user read it`,
      ],
    };
  }

  return parseConfigFile(text);
}
