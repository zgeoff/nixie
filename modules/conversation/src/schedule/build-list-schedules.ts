import { done } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { RECORD_PAGE_BYTES } from '@heynixie/threads';
import { formatTiming } from '@heynixie/timers';
import { z } from 'zod';
import { readScheduleContent } from './read-schedule-content.ts';
import { listedSchedule, scheduleIDField } from './schedule-content.ts';
import { SCHEDULE_IMPACT } from './schedule-impact.ts';
import { toScheduleTimerKey } from './to-schedule-timer-key.ts';
import type { ListedSchedule, ScheduleOperation, SchedulePorts, ScheduleScope } from './types.ts';

const inputSchema = z.strictObject({
  cursor: z
    .string()
    .regex(/^[1-9][0-9]*$/u)
    .refine((cursor) => Number.isSafeInteger(Number(cursor)))
    .describe('The next cursor from the previous page.')
    .exactOptional(),
});

const outputSchema = z.strictObject({
  items: z.array(listedSchedule),
  next: z.string().nullable(),
});

const BATCH_SIZE = 12;

export function buildListSchedules(
  ports: Pick<SchedulePorts, 'readZone' | 'timers'>,
): ScheduleOperation<z.infer<typeof inputSchema>, z.infer<typeof outputSchema>> {
  return {
    description:
      'Lists scheduled threads, most recently set first. Each shows its agent, opening message, author, original setter, next time and state. A held schedule shows why it could not open a thread. Pass next as cursor when more schedules remain.',
    toolName: 'threads_list_schedules',
    input: inputSchema,
    content: [],
    output: outputSchema,
    impact: () => ({ ...SCHEDULE_IMPACT, changesData: false }),
    describe: () => ({ sentence: 'List scheduled threads', fields: [] }),
    apply: async (tx, input) => {
      const zone = await ports.readZone(tx.wired);

      const items: ListedSchedule[] = [];
      let bytes = 0;
      let next: string | null = null;

      for await (const row of readScheduleRows(tx, input.cursor)) {
        const content = await readScheduleContent(tx, row);

        if (content === null) {
          continue;
        }

        const [nextAtMs = null] =
          row.state === 'scheduled'
            ? await ports.timers.readNext(tx.wired, toScheduleTimerKey(row.schedule_id), 1)
            : [];

        const item = {
          ...content,
          scheduleID: scheduleIDField.parse(row.schedule_id),
          timing: formatTiming(content.when, zone),
          nextAtMs,
          state: row.state,
          reason: row.reason,
        };

        bytes += Buffer.byteLength(JSON.stringify(item)) + 1;

        if (items.length > 0 && (bytes > RECORD_PAGE_BYTES || items.length === BATCH_SIZE)) {
          return done({ items, next });
        }

        items.push(item);

        next = String(row.set_seq);
      }

      return done({ items, next: null });
    },
  };
}

async function* readScheduleRows(tx: ReadTx<ScheduleScope>, cursor: string | undefined) {
  let before = cursor === undefined ? Number.MAX_SAFE_INTEGER : Number(cursor);

  for (;;) {
    const rows = await tx.db
      .selectFrom('conversation_schedules')
      .selectAll()
      .where('set_seq', '<', before)
      .orderBy('set_seq', 'desc')
      .limit(BATCH_SIZE)
      .execute();

    for (const row of rows) {
      before = row.set_seq;
      yield row;
    }

    if (rows.length < BATCH_SIZE) {
      return;
    }
  }
}
