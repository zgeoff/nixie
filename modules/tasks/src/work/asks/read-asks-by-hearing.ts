import type { ReadTx } from '@heynixie/kernel';
import type { TaskAskRow, TaskRunRow, TasksScope } from '../../types.ts';
import { parseAskKeys } from '../state/parse-ask-keys.ts';
import type { TaskParts } from '../types.ts';
import { pickAskHearing } from './pick-ask-hearing.ts';
import type { AskHearing } from './pick-ask-hearing.ts';
import { readAsksOf } from './read-asks-of.ts';

// The open questions to the task whose run this is: heard, which the run's thread has read, and gone,
// which nobody will read. It leaves out one that still waits there.
export async function readAsksByHearing(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
  run: TaskRunRow,
): Promise<Readonly<Record<Exclude<AskHearing, 'unread'>, readonly TaskAskRow[]>>> {
  const asks = await readAsksOf(tx, run.task_id);

  const keyed = asks.map((ask) => ({ ask, keys: parseAskKeys(ask.message_keys) }));

  const states = await parts.messages.readDelivered(
    tx.wired,
    run.thread_id,
    keyed.flatMap((one) => one.keys),
  );

  const groups = Map.groupBy(keyed, (one) =>
    pickAskHearing(one.keys.map((key) => states.get(key))),
  );

  return {
    heard: (groups.get('heard') ?? []).map((one) => one.ask),
    gone: (groups.get('gone') ?? []).map((one) => one.ask),
  };
}
