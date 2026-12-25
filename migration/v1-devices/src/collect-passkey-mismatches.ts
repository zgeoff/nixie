import type { JsonObject } from '@heynixie/events';
import type { Mismatch } from '@heynixie/v1-import/extension';

export interface PasskeyEvent {
  readonly kind: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly payload: JsonObject | null;
}

// One mismatch for each v1 passkey whose events in the staged store differ from those it needs, and
// one for each passkey in the store that v1 never had. It names a passkey by its ID alone.
export function collectPasskeyMismatches(
  expected: ReadonlyMap<string, readonly PasskeyEvent[]>,
  staged: ReadonlyMap<string, readonly PasskeyEvent[]>,
): Mismatch[] {
  const differing = [...expected]
    .filter(([passkeyID, events]) => !Bun.deepEquals(events, staged.get(passkeyID) ?? [], true))
    .map(([passkeyID]) => ({
      what: `passkey ${passkeyID}`,
      detail: 'its events in the new store differ from the ones that v1 gives',
    }));

  const unknown = [...staged.keys()]
    .filter((passkeyID) => !expected.has(passkeyID))
    .map((passkeyID) => ({
      what: `passkey ${passkeyID}`,
      detail: 'the new store holds it, and v1 has no such passkey',
    }));

  return [...differing, ...unknown];
}
