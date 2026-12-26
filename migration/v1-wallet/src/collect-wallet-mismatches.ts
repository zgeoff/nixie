import type { Mismatch } from '@heynixie/v1-import/extension';

export interface KeptEvent {
  readonly kind: string;
  readonly subjectID: string;
  readonly atMs: number;
  readonly clear: unknown;

  // null for an erased event
  readonly payload: unknown;
}

// One mismatch for each event of the wallet that differs from what v1 gives. It names a purchase by
// its ID alone, and never says what was bought.
export function collectWalletMismatches(
  expected: readonly KeptEvent[],
  staged: readonly KeptEvent[],
): Mismatch[] {
  const wanted = new Map(expected.map((event) => [toKey(event), event]));
  const kept = new Map(staged.map((event) => [toKey(event), event]));

  return [
    ...[...wanted]
      .filter(([key, event]) => !Bun.deepEquals(event, kept.get(key), true))
      .map(([key]) => ({ what: key, detail: 'the new store differs from what v1 gives' })),
    ...[...kept.keys()]
      .filter((key) => !wanted.has(key))
      .map((key) => ({ what: key, detail: 'the new store holds it, and v1 has no such purchase' })),
  ];
}

function toKey(event: KeptEvent): string {
  return `${event.kind} ${event.subjectID}`;
}
