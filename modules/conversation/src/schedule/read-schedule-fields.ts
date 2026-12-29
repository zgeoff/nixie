import type { DescriptionField } from '@heynixie/kernel';
import { formatTiming } from '@heynixie/timers';
import { readScheduleContent } from './read-schedule-content.ts';
import { readScheduleRow } from './read-schedule-row.ts';
import type { SchedulePorts, ScheduleReadTx, ScheduleWhen } from './types.ts';

interface ScheduleFieldsInput {
  readonly scheduleID: string;
  readonly message?: string;
  readonly when?: ScheduleWhen;
}

export async function readScheduleFields(
  tx: ScheduleReadTx,
  ports: Pick<SchedulePorts, 'readZone'>,
  input: ScheduleFieldsInput,
): Promise<DescriptionField[]> {
  const row = await readScheduleRow(tx, input.scheduleID);

  if (row === undefined) {
    return [{ label: 'Schedule', value: 'Gone' }];
  }

  const current = await readScheduleContent(tx, row);

  const when = input.when ?? current?.when;

  const zone = await ports.readZone(tx.wired);

  return [
    { label: 'Agent', value: row.agent_id },
    {
      label: 'Message',
      value: input.message ?? current?.message ?? 'The opening message could not be read.',
      ...(input.message === undefined ? {} : { edit: { kind: 'text', path: ['message'] } }),
    },
    ...(when === undefined ? [] : [{ label: 'When', value: formatTiming(when, zone) }]),
  ];
}
