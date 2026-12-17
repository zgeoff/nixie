import { parseTriggerColumn } from '../state/parse-trigger-column.ts';
import type { JobRow } from '../types.ts';
import { pickFollowedZone, resolveZone } from './resolve-zone.ts';
import type { ZonedNextTimer } from './write-next-timer.ts';

// The job's trigger with the zone it reads in now.
export function readZonedNext(row: JobRow, ownerZone: string): Omit<ZonedNextTimer, 'afterMs'> {
  const trigger = parseTriggerColumn(row.trigger);

  return {
    jobID: row.job_id,
    trigger,
    zone: resolveZone(trigger, ownerZone),
    followedZone: pickFollowedZone(trigger, ownerZone),
  };
}
