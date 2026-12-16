// records.step_key is unique, so the claim on one occurrence lands once.
export function buildTakenStepKey(key: string): string {
  return `handoff:${key}`;
}
