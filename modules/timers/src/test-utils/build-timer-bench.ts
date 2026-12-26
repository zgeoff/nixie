import type { ServiceContext } from '@heynixie/kernel';
import { z } from 'zod';
import { timerSubjectType } from '../constants.ts';
import type { TimersOptions } from '../service/create-timers-service.ts';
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

// What a test needs of the test host it started with the service.
export interface TimerHost {
  readonly runWorker: (name: string) => Promise<unknown>;
  readonly read: (
    feature: Owner,
    work: (tx: OwnerReadTx) => Promise<TimerLine[]>,
  ) => Promise<TimerLine[]>;
}

// The real timers service for a feature's tests, with what it keeps in reach. A test moves the
// clock and then calls run, as the worker would at that time.
export function buildTimerBench(host: () => TimerHost, options: TimersOptions = {}) {
  const service = timers.create(options);
  const owner = service.owner;

  if (owner === undefined) {
    throw new Error('the timers service owns its tables');
  }

  return {
    service,
    subjectType: timerSubjectType,
    run: () => host().runWorker(`${service.key}.due-timers`),
    readTimers: () =>
      host().read(owner, async (tx) => {
        const rows = await tx.db
          .selectFrom(`${service.key}_timers`)
          .select([
            'key',
            'due_at_ms as dueAtMs',
            'next_try_at_ms as nextTryAtMs',
            'attempts',
            'state',
          ])
          .orderBy('due_at_ms')
          .orderBy('key')
          .execute();

        return rows.map((row) => LINE.parse(row));
      }),
  };
}
