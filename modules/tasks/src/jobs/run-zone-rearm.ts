import type { WorkerPassContext } from '@heynixie/kernel';
import { JOB_SUBJECT_TYPE } from '../constants.ts';
import type { TasksScope, Timers } from '../types.ts';
import { readZonedNext } from './read-zoned-next.ts';
import { writeNextTimer } from './write-next-timer.ts';

export interface ZoneRearmPorts {
  readonly timers: Timers;
  readonly readZone: () => string;
}

// A job that follows the owner's zone arms its next slot again once the zone changes, so a daily
// 09:00 stays at 09:00 where the owner is now. The old timer is cancelled in the same commit.
export async function runZoneRearm(
  context: WorkerPassContext<TasksScope>,
  ports: ZoneRearmPorts,
): Promise<void> {
  const ownerZone = ports.readZone();

  await context.write(async (tx) => {
    const moved = await tx.db
      .selectFrom('tasks_jobs')
      .selectAll()
      .where('state', '=', 'scheduled')
      .where('armed_zone', 'is not', null)
      .where('armed_zone', '!=', ownerZone)
      .execute();

    for (const row of moved) {
      if (row.armed_key !== null) {
        await ports.timers.cancel(tx.wired, row.armed_key);
      }

      const armed = await writeNextTimer(tx, ports.timers, {
        ...readZonedNext(row, ownerZone),
        afterMs: row.after_ms,
      });

      await tx.append({
        kind: 'tasks.rearmed',
        subject: { type: JOB_SUBJECT_TYPE, id: row.job_id },
        clear: { armed: { ...armed } },
      });
    }
  });
}
