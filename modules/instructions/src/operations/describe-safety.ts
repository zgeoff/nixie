import { match } from 'ts-pattern';
import type { PromptSafety } from '../types.ts';

// What an edit does to the safety part, as its card says it, or null when it does nothing to it.
export function describeSafety(safety: PromptSafety | null): string | null {
  return match(safety)
    .with('left-out', () => 'With this change, the prompt leaves out the safety part.')
    .with('replaced', () => 'With this change, other words stand in for the safety part.')
    .with('built-in', null, () => null)
    .exhaustive();
}
