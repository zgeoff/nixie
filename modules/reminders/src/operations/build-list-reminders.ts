import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { RECORD_PAGE_BYTES } from '@heynixie/threads';
import { formatTiming } from '@heynixie/timers';
import { z } from 'zod';
import { READS_REMINDERS } from '../constants.ts';
import { listRemindersInput } from '../inputs/list-reminders-input.ts';
import { parseRecentTimes } from '../state/parse-recent-times.ts';
import { pickReminderDestination } from '../state/pick-reminder-destination.ts';
import { readReminderContent } from '../state/read-reminder-content.ts';
import type {
  ReminderContent,
  ReminderDestination,
  ReminderPorts,
  ReminderRow,
  RemindersScope,
} from '../types.ts';
import { toReminderID } from './to-reminder-id.ts';

const listedReminder = z.strictObject({
  reminderID: field.id('reminders.reminder'),
  name: field.modelText(),
  note: field.modelText(),
  timing: z.string(),
  state: z.enum(['scheduled', 'held', 'delivered']),
  threadID: z.string().exactOptional(),
  heldReason: z.string().exactOptional(),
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
  const addressing = ports.addressing;

  const item =
    addressing === undefined
      ? listedReminder
      : listedReminder.extend({
          threadID: field.id(addressing.threadSubjectType).exactOptional(),
        });

  return {
    description:
      'Lists active and held reminders, and one-time reminders that came in the last 24 hours, newest set first. Each has its ID, name, note, timing and recent times. For a reminder sent to a thread, the list gives its thread and any reason it is held. Use the list to answer what reminders {{ owner.name }} has or to find one to change. When next is present, pass it as after to get more.',
    toolName: 'reminders_list',
    input: listRemindersInput,
    content: [],
    output: listRemindersOutput.extend({ reminders: z.array(item) }),
    impact: () => READS_REMINDERS,
    describe: () => ({ sentence: 'List reminders', fields: [] }),
    apply: async (tx, input) => {
      const zone = await ports.readZone(tx.wired);

      const reminders: ListedReminder[] = [];

      const legacy = await ports.addressing?.readLegacyDestination(tx.wired);

      let used = 0;
      let next: number | null = null;

      for await (const reminder of readReadableReminders(tx, input.after ?? null)) {
        const [nextAtMs = null] =
          reminder.row.state === 'scheduled' && reminder.row.held_reason === null
            ? await ports.timers.readNext(tx.wired, reminder.row.reminder_id, 1)
            : [];

        const destination =
          ports.addressing === undefined
            ? null
            : pickReminderDestination(reminder.row, legacy ?? null);

        const listed = buildListedReminder(reminder, { nextAtMs, zone, destination });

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

// Scan metadata in batches, but open only through the first reminder that won't fit.
// An unreadable row still advances the scan, even across batches.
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

    for (const row of rows) {
      before = row.set_seq;

      const content = await readReminderContent(tx, row);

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
  readonly destination: ReminderDestination | null;

  // The user's IANA zone.
  readonly zone: string;
}

function buildListedReminder(reminder: ReadableReminder, facts: ListedFacts): ListedReminder {
  const state = reminder.row.state === 'delivered' ? 'delivered' : 'scheduled';

  return {
    reminderID: toReminderID(reminder.row.reminder_id),
    name: reminder.content.name,
    note: reminder.content.note,
    timing: formatTiming(reminder.content.when, facts.zone),
    state: reminder.row.held_reason === null ? state : 'held',
    ...(facts.destination === null ? {} : { ...facts.destination }),
    ...(reminder.row.held_reason === null ? {} : { heldReason: reminder.row.held_reason }),
    nextAtMs: facts.nextAtMs,
    cameAtMs: [...parseRecentTimes(reminder.row.recent_ms)],
  };
}
