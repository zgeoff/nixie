import { forgettableKinds } from '@heynixie/contract';
import type { RecordKind } from '@heynixie/log/records';
import { probeOpenPlaceRecord } from '@heynixie/policy/place';
import type { Kysely } from 'kysely';
import type { APITables } from '../types';
import type { FeatureForgettableRecordKind } from './feature-forgettable-record-kind';
import { unthreadedPlaceKinds } from './unthreaded-place-kinds';

// The contract lib cannot see the log's kinds, so this check keeps the list inside them.
const kinds = forgettableKinds satisfies readonly (RecordKind | FeatureForgettableRecordKind)[];

interface ForgettableRecordTarget {
  readonly thread: string;
  readonly sequence: number;
}

export async function probeForgettableRecord(
  db: Kysely<unknown>,
  target: ForgettableRecordTarget,
): Promise<boolean> {
  const row = await db
    .$extendTables<APITables>()
    .selectFrom('records')
    .select('sequence')
    .where('sequence', '=', target.sequence)
    .where((eb) =>
      eb.or([
        eb('thread', '=', target.thread),
        eb.and([eb('thread', 'is', null), eb('kind', 'in', unthreadedPlaceKinds)]),
      ]),
    )
    .where('kind', 'in', kinds)
    .executeTakeFirst();

  return row !== undefined && !(await probeOpenPlaceRecord(db, target.sequence));
}
