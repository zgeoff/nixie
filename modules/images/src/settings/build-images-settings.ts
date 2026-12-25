import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import type { ImagesSettings, ImagesTables } from '../types.ts';
import { defaultProfileField, profilesField } from './constants.ts';

const imagesValuesSchema = z.object({
  defaultProfile: defaultProfileField,
  profiles: profilesField,
});

export type ImagesSettingsStore = ReturnType<typeof buildImagesSettings>;

// The profiles, their prices and the default, which start as the distribution says.
export function buildImagesSettings(defaults: ImagesSettings) {
  return settingsFor<ImagesTables>()({
    owner: 'images',
    type: 'settings',
    schema: imagesValuesSchema,
    defaults: { defaultProfile: defaults.defaultProfile, profiles: { ...defaults.profiles } },
  });
}
