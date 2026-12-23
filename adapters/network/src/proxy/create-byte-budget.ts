export interface ByteBudget {
  // Sets the bytes aside and returns what gives them back, or null when too few are left.
  readonly take: (bytes: number) => (() => void) | null;
}

export function createByteBudget(limitBytes: number): ByteBudget {
  const held = { bytes: 0 };

  return {
    take: (bytes) => {
      if (held.bytes + bytes > limitBytes) {
        return null;
      }

      held.bytes += bytes;

      return () => {
        held.bytes -= bytes;
      };
    },
  };
}
