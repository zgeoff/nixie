// records.step_key is unique, so one occurrence is marked sent once.
export function buildSentStepKey(key: string): string {
  return `delivery:${key}`;
}
