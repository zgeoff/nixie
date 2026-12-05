const added = new Map<string, readonly string[]>();

// The tools, by name prefix, that act on the desktop and so wait while a person holds it, beside the
// computer's own tools. Each feature that has such a tool adds its prefixes under its own key once it
// starts, and a feature that is off adds none. The server clears the list at its start.
export const takeoverGuardedTools = {
  add: (key: string, prefixes: readonly string[]): void => {
    added.set(key, prefixes);
  },
  remove: (key: string, prefixes: readonly string[]): void => {
    if (added.get(key) === prefixes) {
      added.delete(key);
    }
  },
  clear: (): void => {
    added.clear();
  },
  list: (): readonly string[] => [...added.values()].flat(),
};
