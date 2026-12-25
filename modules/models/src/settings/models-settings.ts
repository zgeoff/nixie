import { settingsFor } from '@heynixie/settings';
import type { ModelsTables, ModelsValues } from '../types.ts';
import { modelsValuesSchema } from './models-values-schema.ts';

const defaults: ModelsValues = {
  choices: null,
  added: [],
  contextWindows: { conversation: null, task: null },
  keepCopies: null,
};

export const modelsSettings = settingsFor<ModelsTables>()({
  owner: 'models',
  type: 'settings',
  schema: modelsValuesSchema,
  defaults,
});
