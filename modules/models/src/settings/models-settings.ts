import { settingsFor } from '@heynixie/settings';
import type { ModelsTables, ModelsValues } from '../types.ts';
import { modelsValuesSchema } from './models-values-schema.ts';

const defaults: ModelsValues = {
  profiles: {},
  roles: { conversation: null, task: null, changedAtMs: null },
};

// Profiles are one key, so a change writes every profile, and roles are their own key.
export const modelsSettings = settingsFor<ModelsTables>()({
  owner: 'models',
  type: 'settings',
  schema: modelsValuesSchema,
  defaults,
});
