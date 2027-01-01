import type { UnknownKey } from '@heynixie/environment';
import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { NixieEnv } from '../types.ts';
import { CONFIG_SETTINGS } from './config-settings.ts';
import type { ConfigSetting } from './config-settings.ts';
import { formatConfigKey } from './format-config-key.ts';
import { REFUSED_SETTINGS, RETIRED_SETTINGS } from './retired-settings.ts';

export interface ConfigFile {
  // Each setting the file gives, as the variable that would hold it.
  readonly given: NixieEnv;

  // One line for each refusal, with no value in it.
  readonly refusals: readonly string[];

  // Each key that is no setting, sorted.
  readonly unknownKeys: readonly UnknownKey[];
}

const SETTINGS: ReadonlyMap<string, ConfigSetting & { readonly name: string }> = new Map(
  Object.entries(CONFIG_SETTINGS).map(([name, setting]) => [
    formatConfigKey(name),
    { ...setting, name },
  ]),
);

const EXPECTED: Readonly<Record<ConfigSetting['shape'], string>> = {
  text: 'must be text, so put quotes around it',
  integer: 'must be a number',
  number: 'must be a number',
  list: 'must be a list of texts',
  mapping: 'must be a mapping',
};

const REFUSED_HINTS: ReadonlyMap<string, string> = new Map(
  Object.entries(RETIRED_SETTINGS).flatMap(([name, hint]) =>
    REFUSED_SETTINGS.has(name) ? [[formatConfigKey(name), hint]] : [],
  ),
);

// Reads the settings file into the variables that its keys stand for, so one schema checks a setting
// wherever it comes from.
export function parseConfigFile(text: string): ConfigFile {
  let parsed: unknown;

  try {
    parsed = Bun.YAML.parse(text);
  } catch {
    // the parser's message can quote the file
    return buildRefusedFile('the settings file is not valid YAML');
  }

  // a file of comments alone
  if (parsed === null || parsed === undefined) {
    return { given: {}, refusals: [], unknownKeys: [] };
  }

  if (!isRecord(parsed)) {
    return buildRefusedFile('the settings file must hold keys, such as owner_zone: UTC');
  }

  const given: Record<string, string> = {};
  const refusals: string[] = [];
  const unknownKeys: string[] = [];

  for (const [key, value] of Object.entries(parsed)) {
    const setting = SETTINGS.get(key);

    if (setting === undefined) {
      const stop = value === null ? undefined : REFUSED_HINTS.get(key);

      if (stop === undefined) {
        unknownKeys.push(key);
      } else {
        refusals.push(`refused bad-setting: ${key} in the settings file ${stop}`);
      }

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

  return {
    given,
    refusals,
    unknownKeys: unknownKeys.toSorted().map((key) => buildUnknownKey(key)),
  };
}

function buildRefusedFile(detail: string): ConfigFile {
  return { given: {}, refusals: [`refused bad-config: ${detail}`], unknownKeys: [] };
}

function formatValue(value: unknown, shape: ConfigSetting['shape']): string | null {
  return match(shape)
    .with('integer', 'number', () => (typeof value === 'number' ? String(value) : null))
    .with('text', () => (typeof value === 'string' ? value : null))
    .with('list', () =>
      Array.isArray(value) && value.every((item) => typeof item === 'string')
        ? value.join(',')
        : null,
    )
    .with('mapping', () => (isRecord(value) ? JSON.stringify(value) : null))
    .exhaustive();
}

const RETIRED_HINTS: ReadonlyMap<string, string> = new Map(
  Object.entries(RETIRED_SETTINGS).map(([name, hint]) => [formatConfigKey(name), hint]),
);

function buildUnknownKey(key: string): UnknownKey {
  const hint = RETIRED_HINTS.get(key);

  return hint === undefined ? { key } : { key, hint };
}
