import type { Log } from '@heynixie/log/records';
import { isRecord } from '@zgeoff/std';
import type { Destination, Operation, Parsed, TakenOccurrence } from '../types';
import { readPendingDeliveries } from './read-pending-deliveries';
import { runDeliveryPass } from './run-delivery-pass';

type EmptyInput = Readonly<Record<string, never>>;

type PassResult = Awaited<ReturnType<typeof runDeliveryPass>>;

export interface ReminderOperationDeps {
  readonly log: Log;
  readonly destination: Destination;
}

export interface ReminderOperations {
  readonly 'reminders.pending': Operation<
    EmptyInput,
    readonly Pick<TakenOccurrence, 'dueAt' | 'key'>[]
  >;
  readonly 'reminders.deliver_due': Operation<EmptyInput, PassResult>;
}

export interface ReminderFeature {
  readonly operations: ReminderOperations;

  // one timed pass, after any pass already running; it sends nothing when signal aborted first
  readonly runPass: (signal: AbortSignal) => Promise<PassResult>;
}

// The calls on the reminders the working copy took over, and the pass that delivers them on a
// timer. The call and the timer share one queue, so passes never overlap. A deliver_due call that
// has started finishes its pass even when the host begins to stop.
export function buildReminderOperations(deps: ReminderOperationDeps): ReminderFeature {
  const queue = { last: Promise.resolve<unknown>(null) };

  const enqueue = (signal: AbortSignal): Promise<PassResult> => {
    const next = runAfter(queue.last, () =>
      signal.aborted
        ? Promise.resolve({ sent: [], failed: [] })
        : runDeliveryPass(deps.log, deps.destination, signal),
    );

    queue.last = next;

    return next;
  };

  return {
    operations: {
      'reminders.pending': {
        parse: parseEmptyInput,
        run: async () => {
          const pending = await readPendingDeliveries(deps.log.writer.db);

          return pending.map((occurrence) => ({ key: occurrence.key, dueAt: occurrence.dueAt }));
        },
      },
      'reminders.deliver_due': {
        parse: parseEmptyInput,
        run: () => enqueue(new AbortController().signal),
      },
    },
    runPass: enqueue,
  };
}

// The earlier pass reported its own failure to its own caller, so the next one starts either way.
async function runAfter<T>(earlier: Promise<unknown>, work: () => Promise<T>): Promise<T> {
  await Promise.allSettled([earlier]);

  return work();
}

function parseEmptyInput(input: unknown): Parsed<EmptyInput> {
  return isRecord(input) && Object.keys(input).length === 0
    ? { kind: 'valid', input: {} }
    : { kind: 'invalid', issue: 'send an empty object' };
}
