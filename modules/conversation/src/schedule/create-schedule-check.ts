import type { HealthCheck, PartReport, ReadTx, WiredReadPort } from '@heynixie/kernel';
import type { ScheduleScope } from './types.ts';

interface HeldSchedule {
  readonly scheduleID: string;

  // Why it is held, in nixie's own words, or null.
  readonly reason: string | null;
}

export async function readHeldSchedules(
  tx: ReadTx<ScheduleScope>,
): Promise<readonly HeldSchedule[]> {
  const rows = await tx.db
    .selectFrom('conversation_schedules')
    .select(['schedule_id', 'reason'])
    .where('state', '=', 'held')
    .orderBy('set_seq')
    .execute();

  return rows.map((row) => ({ scheduleID: row.schedule_id, reason: row.reason }));
}

// Each held schedule opens nothing until someone cancels it, so only you can put it right.
export function createScheduleCheck(
  readHeld: WiredReadPort<[], readonly HeldSchedule[]>,
): HealthCheck {
  return {
    part: 'schedules',
    weight: 'advice',
    check: async (_signal, read) => {
      const found = await read((wired) => readHeld(wired));

      return pickScheduleReport(found);
    },
  };
}

function pickScheduleReport(held: readonly HeldSchedule[]): PartReport {
  const [first, ...rest] = held.map((schedule) => ({
    key: schedule.scheduleID,
    text: ['A scheduled thread is held.', schedule.reason]
      .filter((part) => part !== null)
      .join(' '),
    needsUser: true,
  }));

  return first === undefined ? { isReady: true } : { isReady: false, issues: [first, ...rest] };
}
