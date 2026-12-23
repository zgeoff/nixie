import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const settingsFieldsSchema = z.object({
  version: z.number().int().positive(),
  keys: z.array(z.string()).min(1),
});

const settingsClearSchema = z.object({ settings: settingsFieldsSchema });

export type SettingsClear = z.output<typeof settingsClearSchema>['settings'];

// The envelope fields settings writes beside the sealed values, readable after an erasure.
export function parseSettingsClear(eventKind: string, clear: unknown): SettingsClear {
  return parseStored(eventKind, settingsClearSchema, clear).settings;
}
