import type { Log } from '@heynixie/log/records';
import { isRecord } from '@zgeoff/std';
import type { Operation, Parsed, TakenOccurrence } from '../types';
import { readPendingDeliveries } from './read-pending-deliveries';

type EmptyInput = Readonly<Record<string, never>>;

export interface ReminderOperationDeps {
  readonly log: Log;

  // one delivery pass, run by the host so that passes never overlap
  readonly runPass: () => Promise<readonly string[]>;
}

export interface ReminderOperations {
  readonly 'reminders.pending': Operation<
    EmptyInput,
    readonly Pick<TakenOccurrence, 'dueAt' | 'key'>[]
  >;
  readonly 'reminders.deliver_due': Operation<EmptyInput, { readonly sent: readonly string[] }>;
}

// The calls on the reminders the working copy took over: a read of what is still to deliver, and a
// pass that delivers what is due now.
export function buildReminderOperations(deps: ReminderOperationDeps): ReminderOperations {
  return {
    'reminders.pending': {
      parse: parseEmptyInput,
      run: async () => {
        const pending = await readPendingDeliveries(deps.log.writer.db);

        return pending.map((occurrence) => ({ key: occurrence.key, dueAt: occurrence.dueAt }));
      },
    },
    'reminders.deliver_due': {
      parse: parseEmptyInput,
      run: async () => ({ sent: await deps.runPass() }),
    },
  };
}

function parseEmptyInput(input: unknown): Parsed<EmptyInput> {
  return isRecord(input) && Object.keys(input).length === 0
    ? { kind: 'valid', input: {} }
    : { kind: 'invalid', issue: 'send an empty object' };
}
