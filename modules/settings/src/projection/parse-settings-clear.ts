import { z } from 'zod';

const settingsFieldsSchema = z.object({
  version: z.number().int().positive(),
  keys: z.array(z.string()).min(1),
});

const settingsClearSchema = z.object({ settings: settingsFieldsSchema });

export type SettingsClear = z.output<typeof settingsClearSchema>['settings'];

// The envelope fields settings writes beside the sealed values, readable after an erasure.
export function parseSettingsClear(clear: unknown, eventID: string): SettingsClear {
  const parsed = settingsClearSchema.safeParse(clear);

  if (!parsed.success) {
    throw new Error(`settings event ${eventID} has no settings fields in its envelope`);
  }

  return parsed.data.settings;
}
