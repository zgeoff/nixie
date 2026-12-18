import { done, meaning } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { OPEN_STATES, READS_REMINDERS } from '../constants.ts';
import { listRemindersInput } from '../inputs/list-reminders-input.ts';
import { readReminderViews } from '../state/read-reminder-views.ts';
import type { ReminderOptions, RemindersScope } from '../types.ts';
import { toReminderID } from './to-reminder-id.ts';

const reminderViewOutput = z.object({
  reminderID: meaning.id('reminders.reminder'),
  occurrenceID: z.string(),
  ownerID: z.string(),
  text: meaning.ownerText(),
  dueAtMs: meaning.time(),
  state: z.enum(['scheduled', 'waiting', 'failing', 'delivered', 'cancelled']),
  attempts: z.int(),
  lastReason: z.string().nullable(),
  receipt: z.string().nullable(),
  createdAtMs: meaning.time(),
  settledAtMs: meaning.time().nullable(),
});

const listRemindersOutput = z.array(reminderViewOutput);

// Every text it opens is one of the action's reads, so the listed reminders are its sources.
export function buildListReminders(
  seesAll: ReminderOptions['seesAll'],
): Operation<
  RemindersScope,
  z.infer<typeof listRemindersInput>,
  z.infer<typeof listRemindersOutput>
> {
  return {
    description:
      'Lists reminders, each with its ID, text, due time and state. Use it to answer what reminders the owner has, or to find the ID to change one. ' +
      'Set include to all for reminders that came or were cancelled too.',
    toolName: 'reminders_list',
    input: listRemindersInput,
    output: listRemindersOutput,
    impact: () => READS_REMINDERS,
    describe: (input) => ({
      sentence: input.include === 'all' ? 'List every reminder' : 'List upcoming reminders',
      fields: [],
      approvingChangesNothing: true,
    }),
    apply: async (tx, input) => {
      let query = tx.db.selectFrom('reminders_items').selectAll();

      if (!seesAll(tx.action.actor)) {
        query = query.where('owner_id', '=', tx.action.actor.id);
      }

      if (input.include !== 'all') {
        query = query.where('state', 'in', OPEN_STATES);
      }

      const rows = await query
        .orderBy('due_at_ms')
        .orderBy('created_at_ms')
        .orderBy('reminder_id')
        .execute();

      const views = await readReminderViews(tx, rows);

      const listed: z.infer<typeof listRemindersOutput> = [];

      for (const view of views) {
        listed.push({ ...view, reminderID: toReminderID(view.reminderID) });
      }

      return done(listed);
    },
  };
}
