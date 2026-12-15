import type { Feature, Operations } from './types.ts';

// Declares a feature: its name, a short summary for the model's index, and its operations.
export function feature<const N extends string, const Ops extends Operations>(
  name: N,
  summary: string,
  ops: Ops,
  options: { requires?: readonly string[] } = {},
): Feature<N, Ops> {
  return { name, summary, ops, requires: options.requires ?? [] };
}
