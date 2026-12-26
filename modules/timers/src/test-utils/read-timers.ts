import type { ServiceContext } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { TIMERS_SERVICE } from '../service/attach-key.ts';
import { timers } from '../service/timers.ts';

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

type Owner = NonNullable<ReturnType<typeof timers.create>['owner']>;

// A read of any owner's tables, as a service reads its own.
type OwnerReadTx = Parameters<Parameters<ServiceContext['read']>[0]>[0];

// What a read needs of the test host that started the timers service.
export interface TimerReadHost {
  readonly read: (
    feature: Owner,
    work: (tx: OwnerReadTx) => Promise<TimerLine[]>,
  ) => Promise<TimerLine[]>;
}

// Every timer of a test host that runs the timers service, soonest due first, for a test that did
// not build the service itself.
export function readTimers(host: TimerReadHost): Promise<TimerLine[]> {
  const owner = timers.create().owner;

  invariant(owner, 'the timers service owns its tables');

  return host.read(owner, async (tx) => {
    const rows = await tx.db
      .selectFrom(`${TIMERS_SERVICE}_timers`)
      .select(['key', 'due_at_ms as dueAtMs', 'next_try_at_ms as nextTryAtMs', 'attempts', 'state'])
      .orderBy('due_at_ms')
      .orderBy('key')
      .execute();

    return rows.map((row) => LINE.parse(row));
  });
}
