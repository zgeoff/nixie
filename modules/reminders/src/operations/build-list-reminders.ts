import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { RECORD_PAGE_BYTES } from '@heynixie/threads';
import { formatTiming } from '@heynixie/timers';
import { z } from 'zod';
import { READS_REMINDERS } from '../constants.ts';
import { listRemindersInput } from '../inputs/list-reminders-input.ts';
import { parseRecentTimes } from '../state/parse-recent-times.ts';
import { parseReminderContent } from '../state/parse-reminder-content.ts';
import type { ReminderContent, ReminderPorts, ReminderRow, RemindersScope } from '../types.ts';
import { toReminderID } from './to-reminder-id.ts';

const listedReminder = z.strictObject({
  reminderID: field.id('reminders.reminder'),
  name: field.modelText(),
  note: field.modelText(),
  timing: z.string(),
  state: z.enum(['scheduled', 'delivered']),
  nextAtMs: field.time().nullable(),
  cameAtMs: z.array(field.time()),
});

const listRemindersOutput = z.strictObject({
  reminders: z.array(listedReminder),
  next: z.int().nullable(),
});

type ListedReminder = z.infer<typeof listedReminder>;

// Every text it opens is one of the action's reads, so the listed reminders are its sources.
export function buildListReminders(
  ports: ReminderPorts,
): Operation<
  RemindersScope,
  z.infer<typeof listRemindersInput>,
  z.infer<typeof listRemindersOutput>
> {
  return {
    description:
      'Lists the reminders still to come, and the one-time reminders that came in the last 24 hours, the one set last first. Each has its ID, name, note, time in words, state, next time and the last 3 times it came. Use it to answer what reminders {{ owner.name }} has, or to find the ID of one to change. Cancelled reminders are left out. When next is not null, more are left, so pass it as after.',
    toolName: 'reminders_list',
    input: listRemindersInput,
    content: [],
    output: listRemindersOutput,
    impact: () => READS_REMINDERS,
    describe: () => ({ sentence: 'List reminders', fields: [] }),
    apply: async (tx, input) => {
      const zone = await ports.readZone(tx.wired);

      const reminders: ListedReminder[] = [];
      let used = 0;
      let next: number | null = null;

      for await (const reminder of readReadableReminders(tx, input.after ?? null)) {
        const [nextAtMs = null] =
          reminder.row.state === 'scheduled'
            ? await ports.timers.readNext(tx.wired, reminder.row.reminder_id, 1)
            : [];

        const listed = buildListedReminder(reminder, { nextAtMs, zone });

        used += Buffer.byteLength(JSON.stringify(listed)) + (reminders.length > 0 ? 1 : 0);

        // Always give the first item, so even an oversized reminder advances the cursor.
        if (reminders.length > 0 && used > RECORD_PAGE_BYTES) {
          return done({ reminders, next });
        }

        reminders.push(listed);

        next = reminder.row.set_seq;
      }

      return done({ reminders, next: null });
    },
  };
}

interface ReadableReminder {
  readonly row: ReminderRow;
  readonly content: ReminderContent;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 8;

// Open a few payloads together. An unreadable row still advances the scan, even across batches.
async function* readReadableReminders(
  tx: ReadTx<RemindersScope>,
  after: number | null,
): AsyncGenerator<ReadableReminder> {
  let before = after ?? Number.MAX_SAFE_INTEGER;

  for (;;) {
    const rows = await tx.db
      .selectFrom('reminders_items')
      .selectAll()
      .where((eb) =>
        eb.or([
          eb('state', '=', 'scheduled'),
          eb.and([eb('state', '=', 'delivered'), eb('delivered_at_ms', '>=', tx.nowMs - DAY_MS)]),
        ]),
      )
      .where('set_seq', '<', before)
      .orderBy('set_seq', 'desc')
      .limit(BATCH_SIZE)
      .execute();

    const payloads = await tx.readPayloads(rows.map((row) => row.content_event_id));

    for (const row of rows) {
      before = row.set_seq;

      const content = parseReminderContent(payloads.get(row.content_event_id));

      if (content !== null) {
        yield { row, content };
      }
    }

    if (rows.length < BATCH_SIZE) {
      return;
    }
  }
}

interface ListedFacts {
  readonly nextAtMs: number | null;

  // The user's IANA zone.
  readonly zone: string;
}

function buildListedReminder(reminder: ReadableReminder, facts: ListedFacts): ListedReminder {
  return {
    reminderID: toReminderID(reminder.row.reminder_id),
    name: reminder.content.name,
    note: reminder.content.note,
    timing: formatTiming(reminder.content.when, facts.zone),
    state: reminder.row.state === 'delivered' ? 'delivered' : 'scheduled',
    nextAtMs: facts.nextAtMs,
    cameAtMs: [...parseRecentTimes(reminder.row.recent_ms)],
  };
}
