import { done, field } from '@heynixie/kernel';
import type { Operation, PayloadOpened, ReadTx } from '@heynixie/kernel';
import { RECORD_PAGE_BYTES, pickPageEntries } from '@heynixie/threads';
import { formatTiming } from '@heynixie/timers';
import { z } from 'zod';
import { READS_REMINDERS } from '../constants.ts';
import { listRemindersInput } from '../inputs/list-reminders-input.ts';
import { parseRecentTimes } from '../state/parse-recent-times.ts';
import { parseReminderContent } from '../state/parse-reminder-content.ts';
import type { ReminderPorts, ReminderRow, RemindersScope } from '../types.ts';
import { toReminderID } from './to-reminder-id.ts';

const listedReminder = z.strictObject({
  reminderID: field.id('reminders.reminder'),

  // null, as the note and the timing are, when the reminder can't be read
  name: field.modelText().nullable(),
  note: field.modelText().nullable(),
  timing: z.string().nullable(),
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
      const rows = await readListedRows(tx, input.after ?? null);
      const payloads = await tx.readPayloads(rows.map((row) => row.content_event_id));
      const zone = await ports.readZone(tx.wired);

      const listed: ListedReminder[] = [];

      for (const row of rows) {
        const [nextAtMs = null] =
          row.state === 'scheduled'
            ? await ports.timers.readNext(tx.wired, row.reminder_id, 1)
            : [];

        listed.push(
          buildListedReminder(row, payloads.get(row.content_event_id), { nextAtMs, zone }),
        );
      }

      const page = pickPageEntries(listed, RECORD_PAGE_BYTES);

      return done({
        reminders: [...page],
        next: page.length < rows.length ? (rows[page.length - 1]?.set_seq ?? null) : null,
      });
    },
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

// More than fit on a page of RECORD_PAGE_BYTES, whatever their words, so a page never ends for want
// of rows.
const PAGE_ROWS = 200;

function readListedRows(
  tx: ReadTx<RemindersScope>,
  after: number | null,
): Promise<readonly ReminderRow[]> {
  return tx.db
    .selectFrom('reminders_items')
    .selectAll()
    .where((eb) =>
      eb.or([
        eb('state', '=', 'scheduled'),
        eb.and([eb('state', '=', 'delivered'), eb('delivered_at_ms', '>=', tx.nowMs - DAY_MS)]),
      ]),
    )
    .where('set_seq', '<', after ?? Number.MAX_SAFE_INTEGER)
    .orderBy('set_seq', 'desc')
    .limit(PAGE_ROWS)
    .execute();
}

interface ListedFacts {
  readonly nextAtMs: number | null;

  // The user's IANA zone.
  readonly zone: string;
}

function buildListedReminder(
  row: ReminderRow,
  opened: PayloadOpened | undefined,
  facts: ListedFacts,
): ListedReminder {
  const content = parseReminderContent(opened);

  return {
    reminderID: toReminderID(row.reminder_id),
    name: content?.name ?? null,
    note: content?.note ?? null,
    timing: content === null ? null : formatTiming(content.when, facts.zone),
    state: row.state === 'delivered' ? 'delivered' : 'scheduled',
    nextAtMs: facts.nextAtMs,
    cameAtMs: [...parseRecentTimes(row.recent_ms)],
  };
}
