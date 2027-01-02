import type { WebModule } from '../modules/types.ts';

// The words that the feature which sent a message has for you, or null when it has none.
export function describeSentMessage(
  modules: readonly WebModule<string>[],
  sender: string,
  text: string,
): string | null {
  return modules.find((module) => module.name === sender)?.describeMessage?.(text) ?? null;
}
