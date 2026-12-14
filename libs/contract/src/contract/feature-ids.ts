// The one list of switchable features. Every union and schema of a feature derives from it.
export const featureIDs = [
  'computer',
  'code',
  'voice',
  'devices',
  'google',
  'mcp',
  'coding',
  'search',
  'images',
  'listen',
  'mail',
  'spend',
  'phone',
  'vault',
  'wallet',
  'reminders',
] as const;

export type FeatureID = (typeof featureIDs)[number];
