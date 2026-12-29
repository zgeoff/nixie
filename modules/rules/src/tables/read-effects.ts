import type { WiredRead } from '@heynixie/kernel';

// Read the current operations once for the whole grant. A server may change them before the next one.
export function readEffects(wired: WiredRead): (operation: string) => readonly string[] {
  let effects: ReadonlyMap<string, readonly string[]> | undefined;

  return (operation) => {
    effects ??= new Map(
      wired.readInstalled().operations.map((listed) => [listed.operation, listed.effects]),
    );

    const named = effects.get(operation);

    return named === undefined || named.length === 0 ? [operation] : named;
  };
}
