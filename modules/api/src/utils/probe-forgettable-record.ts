import { forgettableKinds } from '@heynixie/contract';
import { probeOpenPlaceRecord } from '@heynixie/policy/place';
import type { Kysely } from 'kysely';
import type { APITables } from '../types';
import { unthreadedPlaceKinds } from './unthreaded-place-kinds';

// The list holds the kinds that a module's own descriptor adds, which the API cannot see, so it
// stays plain text here. The server's descriptors generate it.
const kinds: ReadonlySet<string> = new Set(forgettableKinds);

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
    .select('kind')
    .where('sequence', '=', target.sequence)
    .where((eb) =>
      eb.or([
        eb('thread', '=', target.thread),
        eb.and([eb('thread', 'is', null), eb('kind', 'in', unthreadedPlaceKinds)]),
      ]),
    )
    .executeTakeFirst();

  return (
    row !== undefined && kinds.has(row.kind) && !(await probeOpenPlaceRecord(db, target.sequence))
  );
}
