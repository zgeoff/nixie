import { buildOwner } from '@heynixie/storage';
import type { Store } from '@heynixie/storage';
import { z } from 'zod';
import { TIMERS_MIGRATIONS } from '../schema/timers-migrations.ts';
import { TIMERS_SERVICE } from '../service/attach-key.ts';
import type { TimersTables } from '../types.ts';

// One timer as a test reads it. Its key starts with the feature that set it.
export interface TimerLine {
  readonly key: string;
  readonly dueAtMs: number;
  readonly nextTryAtMs: number;
  readonly attempts: number;
  readonly state: 'pending' | 'fired';
}

const LINE = z.object({
  key: z.string(),
  dueAtMs: z.number(),
  nextTryAtMs: z.number(),
  attempts: z.number(),
  state: z.enum(['pending', 'fired']),
});

// The timers tables as the store holds them, so a read builds no second service.
const TIMERS_OWNER = buildOwner<TimersTables>(TIMERS_SERVICE, TIMERS_MIGRATIONS);

// What a read needs of the test host that started the timers service.
export interface TimerReadHost {
  readonly store: Pick<Store, 'withReadTransaction'>;
}

// Every timer of a test host that runs the timers service, soonest due first, for a test that did
// not build the service itself.
export function readTimers(host: TimerReadHost): Promise<TimerLine[]> {
  return host.store.withReadTransaction(async (tx) => {
    const rows = await TIMERS_OWNER.toTables(tx)
      .selectFrom(`${TIMERS_SERVICE}_timers`)
      .select(['key', 'due_at_ms as dueAtMs', 'next_try_at_ms as nextTryAtMs', 'attempts', 'state'])
      .orderBy('due_at_ms')
      .orderBy('key')
      .execute();

    return rows.map((row) => LINE.parse(row));
  });
}
