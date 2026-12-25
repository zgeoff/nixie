import type { SettingField } from './format-setting.ts';

// What a card calls each part that a task is given.
export const SETTING_LABELS: Readonly<Record<SettingField, string>> = {
  actions: 'Tools',
  places: 'Places',
  persona: 'Reads the persona',
  memory: 'Reads the memory',
  turns: 'Most turns',
  dollars: 'Most dollars',
  uses: 'Most uses of a tool',
  report: 'Report',
  model: 'Model',
  skills: 'Skills',
  accounts: 'Accounts',
  ownNotes: "Writes the assistant's own notes",
};
