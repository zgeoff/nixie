import type { Space, Store } from '@heynixie/core';

export type MemoryStore = Store & { open: () => Promise<void> };

// An in-memory store for trials: each space keeps its records by ID, and a restart loses them.
// A plan can hand out its spaces before start; they refuse every call until the store opens.
export function memoryStore(): MemoryStore {
  const spaces = new Map<string, Map<string, unknown>>();
  const onceKeys = new Map<string, Map<string, string>>();

  let state: 'new' | 'open' | 'closed' = 'new';

  const space = (name: string): Space => {
    const records = spaces.get(name) ?? new Map<string, unknown>();
    const keys = onceKeys.get(name) ?? new Map<string, string>();

    spaces.set(name, records);
    onceKeys.set(name, keys);

    const checkOpen = (): void => {
      if (state !== 'open') {
        throw new Error(
          `store is ${state === 'new' ? 'not open' : 'closed'}; space "${name}" cannot be used`,
        );
      }
    };

    return {
      async list(schema) {
        await Promise.resolve();

        checkOpen();

        return [...records.values()].map((record) => schema.parse(record));
      },
      async read(schema, id) {
        await Promise.resolve();

        checkOpen();

        const record = records.get(id);

        return record === undefined ? undefined : schema.parse(record);
      },
      async put(value) {
        await Promise.resolve();

        checkOpen();

        records.set(value.id, structuredClone(value));

        return value;
      },
      async putOnce(key, value) {
        await Promise.resolve();

        checkOpen();

        const existingID = keys.get(key);

        if (existingID !== undefined && records.has(existingID)) {
          return readSame(records.get(existingID), value);
        }

        keys.set(key, value.id);
        records.set(value.id, structuredClone(value));

        return value;
      },
      async remove(id) {
        await Promise.resolve();

        checkOpen();

        records.delete(id);
      },
    };
  };

  return {
    space,
    async open() {
      await Promise.resolve();

      state = 'open';
    },
    async close() {
      await Promise.resolve();

      state = 'closed';
    },
  };
}

// The first write under a key wins; the stored record has the caller's type because only this
// space wrote it under that key.
function readSame<T>(stored: unknown, fallback: T): T {
  return isSameShape(stored, fallback) ? structuredClone(stored) : fallback;
}

function isSameShape<T>(stored: unknown, sample: T): stored is T {
  return typeof stored === typeof sample && stored !== null;
}
