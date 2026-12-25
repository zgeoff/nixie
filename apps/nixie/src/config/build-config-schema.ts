import type { JsonObject } from '@heynixie/kernel';
import { CONFIG_SETTINGS } from './config-settings.ts';
import type { ConfigSetting } from './config-settings.ts';
import { formatConfigKey } from './format-config-key.ts';

const JSON_TYPES: Readonly<Record<ConfigSetting['shape'], JsonObject>> = {
  text: { type: ['string', 'null'] },
  integer: { type: ['integer', 'null'] },
  number: { type: ['number', 'null'] },
  list: { type: ['array', 'null'], items: { type: 'string' } },
  mapping: { type: ['object', 'null'] },
  mappings: { type: ['array', 'null'], items: { type: 'object' } },
};

// The JSON Schema of the settings file, which an editor checks the file against.
export function buildConfigSchema(): JsonObject {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: "nixie's settings file",
    type: 'object',
    additionalProperties: false,
    properties: Object.fromEntries(
      Object.entries(CONFIG_SETTINGS).map(([name, setting]) => [
        formatConfigKey(name),
        { description: setting.about, ...JSON_TYPES[setting.shape] },
      ]),
    ),
  };
}
