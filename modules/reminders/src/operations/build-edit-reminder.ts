import { done, refuse } from '@heynixie/kernel';
import type { InvalidInput, Operation, ReadTx, WriteTx } from '@heynixie/kernel';
import { formatSchedule } from '@heynixie/timers';
import type { z } from 'zod';
import { CHANGES_REMINDER, REMINDER_SUBJECT_TYPE } from '../constants.ts';
import { editReminderInput } from '../inputs/edit-reminder-input.ts';
import { readReminderContent } from '../state/read-reminder-content.ts';
import { readReminderRow } from '../state/read-reminder-row.ts';
import type { ReminderContent, ReminderPorts, ReminderWhen, RemindersScope } from '../types.ts';
import { buildContentFields } from './build-content-fields.ts';
import { changedOutput } from './changed-output.ts';
import type { Changed } from './changed-output.ts';
import { findWhenIssue } from './find-when-issue.ts';
import { pickFirstTime } from './pick-first-time.ts';
import { readChanged } from './read-changed.ts';
import { readReminderFields } from './read-reminder-fields.ts';
import { WAITING_KINDS, readWaitingReminder } from './read-waiting-reminder.ts';
import type { Found } from './read-waiting-reminder.ts';
import { PAST, buildRefusalSchema } from './reminder-refusal.ts';
import { toStoredContent } from './to-stored-content.ts';
import { writeReminderTimer } from './write-reminder-timer.ts';

const editRefusal = buildRefusalSchema([...WAITING_KINDS, 'past']);

type EditInput = z.infer<typeof editReminderInput>;

export function buildEditReminder(
  ports: ReminderPorts,
): Operation<RemindersScope, EditInput, Changed, z.infer<typeof editRefusal>> {
  return {
    description:
      'Changes the name, the note or the time of a reminder that is still to come, and returns its time in words and its next 3 times. Use it when {{ owner.name }} wants a reminder moved or reworded. Pass at least one of name, note and when. New words alone keep the schedule going, with a time that was skipped or snoozed. A one-time reminder that came and a cancelled one cannot change.',
    toolName: 'reminders_edit',
    input: editReminderInput,
    content: ['name', 'note'],
    output: changedOutput,
    refusal: editRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const emptyIssue = findEmptyEditIssue(input);

      const whenIssue = await readWhenIssue(tx, ports, input);

      const issue = emptyIssue ?? whenIssue;

      if (issue !== null) {
        return issue;
      }

      const found = await readEditedReminder(tx, input);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      ...CHANGES_REMINDER,
      uses: [{ type: REMINDER_SUBJECT_TYPE, id: input.reminderID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Edit a reminder',
      fields: await readEditedFields(tx, ports, input),
    }),
    expiresAtMs: (input) => (input.when !== undefined && 'at' in input.when ? input.when.at : null),
    apply: async (tx, input) => {
      const found = await readEditedReminder(tx, input);

      if (found.kind === 'refused') {
        return found;
      }

      if (
        input.when !== undefined &&
        'at' in input.when &&
        input.when.at <= tx.action.appliedAtMs
      ) {
        return refuse(PAST);
      }

      const reminder = { type: REMINDER_SUBJECT_TYPE, id: input.reminderID } as const;

      await tx.append({
        kind: 'reminders.edited',
        subject: reminder,
        copies: [],
        payload: toStoredContent(found.after),
      });

      if (input.when !== undefined) {
        await writeMovedTimer(tx, ports, input.reminderID, {
          before: found.before.when,
          after: input.when,
        });
      }

      await tx.withdrawQuestions(reminder);

      const changed = await readChanged(tx, ports, input.reminderID, found.after.when);

      return done(changed);
    },
  };
}

function findEmptyEditIssue(input: EditInput): InvalidInput | null {
  return input.name === undefined && input.note === undefined && input.when === undefined
    ? { kind: 'invalid', path: [], message: 'Pass at least one of name, note and when.' }
    : null;
}

async function readWhenIssue(
  tx: ReadTx<RemindersScope>,
  ports: ReminderPorts,
  input: EditInput,
): Promise<InvalidInput | null> {
  if (input.when === undefined) {
    return null;
  }

  return findWhenIssue(input.when, {
    nowMs: tx.nowMs,
    zone: await ports.readZone(tx.wired),
    minGapMinutes: ports.minGapMinutes,
  });
}

// The reminder's words and time before and after the edit, or the refusal to hand back.
async function readEditedReminder(
  tx: ReadTx<RemindersScope>,
  input: EditInput,
): Promise<
  Found<
    { readonly before: ReminderContent; readonly after: ReminderContent },
    (typeof WAITING_KINDS)[number]
  >
> {
  const found = await readWaitingReminder(tx, input.reminderID);

  return found.kind === 'refused'
    ? found
    : { kind: 'found', before: found.content, after: mergeEdit(found.content, input) };
}

function mergeEdit(before: ReminderContent, input: EditInput): ReminderContent {
  return {
    name: input.name ?? before.name,
    note: input.note ?? before.note,
    when: input.when ?? before.when,
  };
}

// The card shows the reminder as the edit would leave it.
async function readEditedFields(
  tx: ReadTx<RemindersScope>,
  ports: ReminderPorts,
  input: EditInput,
) {
  const row = await readReminderRow(tx, input.reminderID);

  const before = row === undefined ? null : await readReminderContent(tx, row);

  if (before === null) {
    return readReminderFields(tx, ports, input.reminderID);
  }

  const zone = await ports.readZone(tx.wired);

  const [nextAtMs = null] =
    input.when === undefined || isSameRepeat(before.when, input.when)
      ? await ports.timers.readNext(tx.wired, input.reminderID, 1)
      : [pickFirstTime(input.when, tx.nowMs, zone)];

  return buildContentFields(mergeEdit(before, input), {
    zone,
    nowMs: tx.nowMs,
    nextAtMs,
    edited: (['name', 'note', 'when'] as const).filter((name) => input[name] !== undefined),
  });
}

// The timers keep a skip and a snooze when the same schedule is set again. A start date left out
// stands for the kept one, except for a repeat of every hour, which counts from none.
function isSameRepeat(before: ReminderWhen, after: ReminderWhen): boolean {
  if ('at' in before || 'at' in after) {
    return false;
  }

  const repeat = after.schedule.repeat;
  const isEveryHour = repeat.frequency === 'hourly' && (repeat.interval ?? 1) === 1;
  const starts = repeat.starts ?? (isEveryHour ? undefined : before.schedule.repeat.starts);
  const asked = starts === undefined ? repeat : { ...repeat, starts };

  return formatSchedule(before.schedule) === formatSchedule({ ...after.schedule, repeat: asked });
}

interface MovedTime {
  readonly before: ReminderWhen;
  readonly after: ReminderWhen;
}

// A time of the same kind goes under the same key, where the timers keep a skip and a snooze of the
// same schedule. One of the other kind starts afresh.
async function writeMovedTimer(
  tx: WriteTx<RemindersScope>,
  ports: ReminderPorts,
  reminderID: string,
  moved: MovedTime,
): Promise<void> {
  if ('at' in moved.before !== 'at' in moved.after) {
    await ports.timers.cancel(tx.wired, reminderID);
  }

  await writeReminderTimer(tx, ports, reminderID, moved.after);
}
