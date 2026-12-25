import type { SettingsRead } from '@heynixie/environment';
import type { MountedFiles } from '../start/types.ts';
import type { NixieEnv, NixieEnvSettings } from '../types.ts';
import { formatConfigKey } from './format-config-key.ts';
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
  const refused = read.kind === 'refused' ? read.lines : [];
  const lines = [...file.refusals, ...refused.map((line) => nameConfigKey(line, file.given))];
  const unknownKeys = [...file.unknownKeys, ...read.unknownKeys];

  return lines.length === 0
    ? { kind: 'read', settings: read.settings, unknownKeys }
    : { kind: 'refused', lines, settings: read.settings, unknownKeys };
}

async function readConfigFile(
  path: string,
  readText: MountedFiles['readText'],
): Promise<ConfigFile> {
  if (path === '') {
    return { given: {}, refusals: [], unknownKeys: [] };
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
      unknownKeys: [],
    };
  }

  return parseConfigFile(text);
}

// Names the key that the person wrote in the file, where a refusal names the variable it stands for.
function nameConfigKey(line: string, given: ConfigFile['given']): string {
  return line.replace(/(?<=^refused bad-setting: )NIXIE_[A-Z_]+/u, (name) =>
    name in given ? `${formatConfigKey(name)} in the settings file` : name,
  );
}
