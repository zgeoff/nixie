import type { WiredPlaces } from '@heynixie/instructions';

// The places the session prompt may point the model at: each one whose feature has an operation in
// the assistant's reach, so the prompt never names a tool the model lacks.
export function pickWiredPlaces(reach: readonly string[]): WiredPlaces {
  const isWired = (feature: string) =>
    reach.some((operation) => operation.startsWith(`${feature}.`));

  return {
    memory: isWired('memory'),
    reminders: isWired('reminders'),
    skills: isWired('skills'),
    notebook: isWired('notebook'),
    tasks: isWired('tasks'),
  };
}
