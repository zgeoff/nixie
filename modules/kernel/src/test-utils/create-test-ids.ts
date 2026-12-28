import type { IDSource } from '../types.ts';

// IDs that differ on every draw and repeat across runs, so a failing test reads the same twice.
export function createTestIDs(): IDSource {
  let drawn = 0;
  let state = 0x9e_37_79_b9;

  // mulberry32: a small seeded generator, so a test can draw millions of distinct byte strings.
  const drawByte = (): number => {
    state = (state + 0x6d_2b_79_f5) >>> 0;

    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);

    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);

    return ((mixed ^ (mixed >>> 14)) >>> 0) % 256;
  };

  return {
    uuid: () => {
      drawn += 1;

      return `00000000-0000-4000-8000-${drawn.toString(16).padStart(12, '0')}`;
    },
    bytes: (count) => Uint8Array.from({ length: count }, drawByte),
  };
}

export function withActorIDs(ids: IDSource, actors: readonly string[]): IDSource {
  const pending = [...actors];

  return { ...ids, uuid: () => pending.shift() ?? ids.uuid() };
}
