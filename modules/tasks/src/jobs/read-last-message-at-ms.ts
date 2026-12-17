import type { WiredReadPort, WriteTx } from '@heynixie/kernel';
import type { Trigger } from '../schedule/types.ts';
import type { TasksScope } from '../types.ts';

export interface QuietPorts {
  readonly readLastOwnerMessageAtMs: WiredReadPort<[], number | null>;
}

// When the owner last spoke, read only for a schedule that waits for a quiet conversation.
export function readLastMessageAtMs(
  tx: WriteTx<TasksScope>,
  ports: QuietPorts,
  trigger: Trigger,
): Promise<number | null> {
  if (!('schedule' in trigger) || trigger.schedule.idleMinutes === undefined) {
    return Promise.resolve(null);
  }

  return ports.readLastOwnerMessageAtMs(tx.wired);
}
