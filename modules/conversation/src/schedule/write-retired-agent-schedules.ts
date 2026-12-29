import { readAgentSchedules } from './read-agent-schedules.ts';
import type { SchedulePorts, ScheduleWriteTx } from './types.ts';
import { writeScheduleCancelled } from './write-schedule-cancelled.ts';

// Call inside retirement before its transaction commits.
export async function writeRetiredAgentSchedules(
  tx: ScheduleWriteTx,
  timers: SchedulePorts['timers'],
  agentID: string,
): Promise<void> {
  const rows = await readAgentSchedules(tx, agentID);

  for (const row of rows) {
    await writeScheduleCancelled(tx, timers, row.schedule_id);
  }
}
