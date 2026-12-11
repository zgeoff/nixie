export interface KeyedHold<Value> {
  // The value made for the key as it stands now: the one held while the key is the same, and a new
  // one once it changed. A make that failed leaves nothing held, so the next read makes it again.
  readonly read: () => Promise<Value>;

  // The value made last, or null while none was made.
  readonly readHeld: () => Promise<Value | null>;

  // Lets go of the value made last, so the next read makes it again whatever the key.
  readonly drop: () => void;
}

interface Held<Value> {
  readonly key: string | null;
  readonly value: Promise<Value>;
}

// Holds one value that was made for a key, such as the sandbox that a stored model key's grant made,
// and makes it again when the key changes.
export function createKeyedHold<Value>(
  readKey: () => Promise<string | null>,
  create: () => Promise<Value>,
): KeyedHold<Value> {
  const state: { held: Held<Value> | null } = { held: null };

  const makeValue = async (key: string | null): Promise<Value> => {
    try {
      return await create();
    } catch (error) {
      if (state.held?.key === key) {
        state.held = null;
      }

      throw error;
    }
  };

  return {
    read: async () => {
      const key = await readKey();

      if (state.held === null || state.held.key !== key) {
        state.held = { key, value: makeValue(key) };
      }

      return state.held.value;
    },
    readHeld: () => {
      const held = state.held;

      return held === null ? Promise.resolve(null) : held.value;
    },
    drop: () => {
      state.held = null;
    },
  };
}
