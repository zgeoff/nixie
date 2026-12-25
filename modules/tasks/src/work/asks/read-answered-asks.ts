import type { ReadTx } from '@heynixie/kernel';
import type { TaskAskRow, TasksScope } from '../../types.ts';
import { readOwnAsks } from './read-own-asks.ts';

interface AskSender {
  // Whether the user writes by themselves, whose message answers whatever the task waits for.
  readonly isUser: boolean;

  // Who writes, as an ask names it.
  readonly asked: string;
}

// The questions of a task that a message to it answers.
export async function readAnsweredAsks(
  tx: Pick<ReadTx<TasksScope>, 'db'>,
  taskID: string,
  sender: AskSender,
): Promise<readonly TaskAskRow[]> {
  const asks = await readOwnAsks(tx, taskID);

  return asks.filter((ask) => sender.isUser || ask.asked === sender.asked);
}
