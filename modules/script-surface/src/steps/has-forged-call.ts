import type { CallPlace } from '@heynixie/script-replay';

// Whether a replay asks for a call that the script's own code can't make: a function it doesn't name, or
// a count that is not the next for its function. A program can change what the sandbox sends, so
// what comes back proves nothing.
export function hasForgedCall(
  calls: readonly CallPlace[],
  heard: readonly CallPlace[],
  functions: readonly string[],
): boolean {
  const counts = new Map<string, Set<number>>();

  for (const call of [...heard, ...calls]) {
    const seen = counts.get(call.operation) ?? new Set();

    if (!functions.includes(call.operation) || seen.has(call.count)) {
      return true;
    }

    counts.set(call.operation, seen.add(call.count));
  }

  return [...counts.values()].some((seen) => Math.max(...seen) !== seen.size);
}
