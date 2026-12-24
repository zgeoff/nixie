import type { ReadTx } from '@heynixie/kernel';
import type { KeptSecret } from '@heynixie/secrets';
import type { Credentials, ModelsScope, Provider, ProviderRow, ProviderState } from '../types.ts';

export interface Connection {
  readonly state: ProviderState;

  // The kept credential, or null for a provider that takes none or has none.
  readonly ref: string | null;
  readonly row: ProviderRow | null;

  // Whether the deployment's settings now name another server than the one its key was taken for.
  readonly isMoved: boolean;
}

// How a provider stands now. It is connected while the secrets service keeps its credential, and one
// that takes none always is.
export async function readConnection<Profile>(
  tx: Pick<ReadTx<ModelsScope>, 'db' | 'nowMs' | 'wired'>,
  provider: Pick<Provider<Profile>, 'id' | 'connect' | 'reaches'>,
  credentials: Credentials,
): Promise<Connection> {
  const row = await tx.db
    .selectFrom('models_providers')
    .selectAll()
    .where('provider', '=', provider.id)
    .executeTakeFirst();

  const list = await credentials[provider.id]?.list(tx);

  const kept = list?.kept.at(-1) ?? null;
  const origin = row?.origin ?? null;
  const isMoved = origin !== null && origin !== provider.reaches.origin;

  return {
    state: pickState({
      takesCredential: provider.connect.kind !== 'none',
      kept: isMoved ? null : kept,
      row: row ?? null,
      nowMs: tx.nowMs,
    }),
    ref: kept?.ref ?? null,
    row: row ?? null,
    isMoved,
  };
}

// A provider's own fault can look like a bad key, so a refused one is tried again after this long.
const REFUSAL_STANDS_MS = 60 * 60_000;

interface ConnectionFacts {
  readonly takesCredential: boolean;
  readonly kept: Pick<KeptSecret, 'isEnded'> | null;
  readonly row: Pick<ProviderRow, 'is_connected' | 'refused_at_ms'> | null;
  readonly nowMs: number;
}

function pickState(facts: ConnectionFacts): ProviderState {
  if (facts.takesCredential) {
    if (facts.kept === null || facts.row?.is_connected !== 1) {
      return 'not-connected';
    }

    if (facts.kept.isEnded) {
      return 'ended';
    }
  }

  const refusedAtMs = facts.row?.refused_at_ms ?? null;

  return refusedAtMs !== null && facts.nowMs - refusedAtMs < REFUSAL_STANDS_MS
    ? 'key-refused'
    : 'connected';
}
