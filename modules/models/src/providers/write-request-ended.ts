import type { PricedRequest } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { readChoices } from '../choices/read-choices.ts';
import { PROVIDER_KINDS } from '../constants.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { findCap } from './find-cap.ts';
import { readConnection } from './read-connection.ts';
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
  const provider = deps.providers.find((candidate) => candidate.id === end.provider);

  if (provider === undefined) {
    return;
  }

  const connection = await readConnection(tx, provider, deps.credentials);
  const read = await readChoices(tx, deps);

  const row = connection.row;

  // An earlier key's cap says nothing of the key that is there now, or of none.
  if (connection.state === 'not-connected' || (row?.connected_seq ?? 0) > end.startedSeq) {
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

async function writeCapEnded(tx: WriteTx<ModelsScope>, end: EndedRequest): Promise<void> {
  const row = await tx.db
    .selectFrom('models_providers')
    .select(['capped_at_ms', 'capped_model'])
    .where('provider', '=', end.provider)
    .executeTakeFirst();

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
