import { isRecord } from '@zgeoff/std';
import type { NixieEnv } from '../types.ts';
import { CONFIG_SETTINGS } from './config-settings.ts';
import type { ConfigSetting } from './config-settings.ts';
import { formatConfigKey } from './format-config-key.ts';

export interface ConfigFile {
  // Each setting the file gives, as the variable that would hold it.
  readonly given: NixieEnv;

  // One line for each refusal, with no value in it.
  readonly refusals: readonly string[];
}

const SETTINGS: ReadonlyMap<string, ConfigSetting & { readonly name: string }> = new Map(
  Object.entries(CONFIG_SETTINGS).map(([name, setting]) => [
    formatConfigKey(name),
    { ...setting, name },
  ]),
);

const EXPECTED: Readonly<Record<ConfigSetting['shape'], string>> = {
  text: 'must be text, so put quotes around it',
  number: 'must be a number',
  list: 'must be a list of texts',
};

// Reads the settings file into the variables that its keys stand for, so one schema checks a setting
// wherever it comes from.
export function parseConfigFile(text: string): ConfigFile {
  let parsed: unknown;

  try {
    parsed = Bun.YAML.parse(text);
  } catch {
    // the parser's message can quote the file
    return { given: {}, refusals: ['refused bad-config: the settings file is not valid YAML'] };
  }

  // a file of comments alone
  if (parsed === null || parsed === undefined) {
    return { given: {}, refusals: [] };
  }

  if (!isRecord(parsed)) {
    return {
      given: {},
      refusals: ['refused bad-config: the settings file must hold keys, such as owner_zone: UTC'],
    };
  }

  const given: Record<string, string> = {};
  const refusals: string[] = [];

  for (const [key, value] of Object.entries(parsed)) {
    const setting = SETTINGS.get(key);

    if (setting === undefined) {
      refusals.push(
        `refused unknown-setting: nixie reads no ${formatKey(key)} from the settings file`,
      );

      continue;
    }

    // a key with nothing after it counts as left out
    if (value === null) {
      continue;
    }

    const written = formatValue(value, setting.shape);

    if (written === null) {
      refusals.push(`refused bad-setting: ${key} in the settings file ${EXPECTED[setting.shape]}`);
      continue;
    }

    given[setting.name] = written;
  }

  return { given, refusals };
}

// A key can be anything that YAML takes, a pasted secret included, so only a plain one is printed.
function formatKey(key: string): string {
  return /^[a-z][a-z_]{0,40}$/iu.test(key) ? `setting named ${key}` : 'such setting';
}

function formatValue(value: unknown, shape: ConfigSetting['shape']): string | null {
  if (shape === 'number') {
    return typeof value === 'number' ? String(value) : null;
  }

  if (shape === 'text') {
    return typeof value === 'string' ? value : null;
  }

  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? value.join(',')
    : null;
}
