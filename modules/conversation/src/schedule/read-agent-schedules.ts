import type { ScheduleReadTx } from './types.ts';

export function readAgentSchedules(tx: ScheduleReadTx, agentID: string) {
  return tx.db
    .selectFrom('conversation_schedules')
    .selectAll()
    .where('agent_id', '=', agentID)
    .where('state', 'in', ['scheduled', 'held'])
    .orderBy('set_seq')
    .execute();
}
