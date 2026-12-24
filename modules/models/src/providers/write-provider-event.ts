import type { WriteTx } from '@heynixie/kernel';
import { PROVIDER_SUBJECT_TYPE } from '../constants.ts';
import type { ModelsScope } from '../types.ts';
import type { ProviderClear } from './parse-provider-clear.ts';

interface ProviderWords {
  readonly account: string;
}

// Every event of a provider is on its one subject, which its first event makes.
export async function writeProviderEvent(
  tx: WriteTx<ModelsScope>,
  event: ProviderClear,
  payload?: ProviderWords,
): Promise<void> {
  const row = await tx.db
    .selectFrom('models_providers')
    .select('subject_id')
    .where('provider', '=', event.clear.provider)
    .executeTakeFirst();

  await tx.append({
    kind: event.kind,
    subject:
      row === undefined
        ? tx.newSubject(PROVIDER_SUBJECT_TYPE)
        : { type: PROVIDER_SUBJECT_TYPE, id: row.subject_id },
    clear: { ...event.clear },
    ...(payload === undefined ? {} : { payload: { ...payload } }),
  });
}
