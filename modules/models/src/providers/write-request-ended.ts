import type { PricedRequest } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { readChoices } from '../choices/read-choices.ts';
import { PROVIDER_KINDS } from '../constants.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { findCap } from './find-cap.ts';
import { writeKeyRefused } from './write-key-refused.ts';
import { writeProviderEvent } from './write-provider-event.ts';

// How a request ended, as the agent tells it.
export type EndedRequest = Pick<
  PricedRequest,
  'provider' | 'model' | 'startedAtMs' | 'startedSeq' | 'error' | 'cutBy'
>;

// Notes what a request's end says of its provider: that it refused the key, that it is at its cap, or
// that it answers again.
export async function writeRequestEnded<Profile>(
  tx: WriteTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  end: EndedRequest,
): Promise<void> {
  await match(end.error)
    .with('auth', () => writeKeyRefused(tx, deps, end))
    .with('billing', 'quota', (by) => writeCapReached(tx, deps, end, by))
    .with(null, () => writeCapEnded(tx, end))
    .otherwise(() => Promise.resolve());
}

// Once for each cap, so the user hears of it once.
async function writeCapReached<Profile>(
  tx: WriteTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  end: EndedRequest,
  by: 'billing' | 'quota',
): Promise<void> {
  if (!deps.providers.some((provider) => provider.id === end.provider)) {
    return;
  }

  const row = await readRow(tx, end.provider);
  const read = await readChoices(tx, deps);

  // An earlier key's cap says nothing of the key that is there now, or of none.
  if (row?.is_connected === 0 || (row?.connected_seq ?? 0) > end.startedSeq) {
    return;
  }

  if (row?.capped_model === end.model || findCap(row, read.choices) !== null) {
    return;
  }

  await writeProviderEvent(tx, {
    kind: PROVIDER_KINDS.capReached,
    clear: { provider: end.provider, model: end.model, by, atMs: tx.nowMs },
  });
}

async function readRow(tx: WriteTx<ModelsScope>, provider: string) {
  const row = await tx.db
    .selectFrom('models_providers')
    .select([
      'provider',
      'is_connected',
      'connected_seq',
      'capped_at_ms',
      'capped_model',
      'capped_by',
    ])
    .where('provider', '=', provider)
    .executeTakeFirst();

  return row ?? null;
}

async function writeCapEnded(tx: WriteTx<ModelsScope>, end: EndedRequest): Promise<void> {
  const row = await readRow(tx, end.provider);

  const cappedAtMs = row?.capped_at_ms ?? null;

  // One that was cut off tells nothing, and neither does one that went out before the cap.
  if (
    end.cutBy !== undefined ||
    cappedAtMs === null ||
    row?.capped_model !== end.model ||
    end.startedAtMs < cappedAtMs
  ) {
    return;
  }

  await writeProviderEvent(tx, {
    kind: PROVIDER_KINDS.capEnded,
    clear: { provider: end.provider },
  });
}
