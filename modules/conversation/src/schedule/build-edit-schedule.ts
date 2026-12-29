import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { findScheduleTimeIssue } from './find-schedule-time-issue.ts';
import { readChangeableSchedule } from './read-changeable-schedule.ts';
import { readScheduleContent } from './read-schedule-content.ts';
import { readScheduleFields } from './read-schedule-fields.ts';
import { readScheduleResult } from './read-schedule-result.ts';
import {
  SCHEDULE_SUBJECT,
  openingMessageField,
  scheduleIDField,
  scheduleRefusal,
  scheduledOutput,
  whenField,
} from './schedule-content.ts';
import { SCHEDULE_IMPACT } from './schedule-impact.ts';
import { SCHEDULE_KINDS } from './schedule-projection.ts';
import type { ScheduleOperation, SchedulePorts, ScheduleScope } from './types.ts';
import { writeScheduleTimer } from './write-schedule-timer.ts';

const inputSchema = z.strictObject({
  scheduleID: scheduleIDField,
  message: openingMessageField.exactOptional(),
  when: whenField.exactOptional(),
});

type Input = z.infer<typeof inputSchema>;

type EditTx = ReadTx<ScheduleScope> & { readonly action: ActionOrigin };

export function buildEditSchedule(
  ports: SchedulePorts,
): ScheduleOperation<Input, z.infer<typeof scheduledOutput>, z.infer<typeof scheduleRefusal>> {
  const readTimeIssue = async (tx: EditTx, input: Input) =>
    input.when === undefined
      ? undefined
      : findScheduleTimeIssue(input.when, {
          nowMs: tx.nowMs,
          ownerZone: await ports.readZone(tx.wired),
        });

  const readEdit = async (tx: EditTx, input: Input) => {
    const found = await readChangeableSchedule(tx, input.scheduleID);

    if (found.kind === 'refused') {
      return found;
    }

    const before = await readScheduleContent(tx, found.row);

    if (before === null) {
      return refuse({
        kind: 'unreadable',
        sentence: 'Cancel this schedule and make a new one with the opening message.',
      } as const);
    }

    const identity =
      input.message === undefined || input.message === before.message
        ? { author: before.author, originThreadID: before.originThreadID }
        : await ports.readAuthor(tx.wired, tx.action);

    if (identity === null) {
      return refuse({
        kind: 'unknown-author',
        sentence: 'The caller has no active agent identity.',
      } as const);
    }

    return {
      kind: 'found',
      row: found.row,
      before,
      after: {
        ...before,
        ...identity,
        message: input.message ?? before.message,
        when: input.when ?? before.when,
      },
    } as const;
  };

  return {
    description:
      'Changes the message or timing of future openings and returns the updated timing. Pass message, when or both. If you change the message, you become its author. To change the agent, cancel this schedule and make another. A held schedule stays held after an edit.',
    toolName: 'threads_edit_schedule',
    input: inputSchema,
    content: ['message'],
    output: scheduledOutput,
    refusal: scheduleRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    impact: (input) => ({
      ...SCHEDULE_IMPACT,
      uses: [{ type: SCHEDULE_SUBJECT, id: input.scheduleID }],
    }),
    check: async (input, tx) => {
      if (input.message === undefined && input.when === undefined) {
        return { kind: 'invalid', path: [], message: 'Pass a message, a time or both.' };
      }

      const issue = await readTimeIssue(tx, input);

      if (issue !== undefined) {
        return issue;
      }

      const edit = await readEdit(tx, input);

      return edit.kind === 'refused' ? edit : undefined;
    },
    describe: async (input, tx) => ({
      sentence: 'Edit a thread schedule',
      fields: await readScheduleFields(tx, ports, input),
    }),
    expiresAtMs: (input) => (input.when !== undefined && 'at' in input.when ? input.when.at : null),
    apply: async (tx, input) => {
      const issue = await readTimeIssue(tx, input);

      if (issue !== undefined) {
        return refuse({ kind: 'past', sentence: issue.message });
      }

      const edit = await readEdit(tx, input);

      if (edit.kind === 'refused') {
        return edit;
      }

      const subject = { type: SCHEDULE_SUBJECT, id: input.scheduleID } as const;
      const isHeld = edit.row.state === 'held';

      await tx.append({ kind: SCHEDULE_KINDS.edited, subject, payload: { ...edit.after } });

      if (input.when !== undefined && !isHeld) {
        await writeScheduleTimer(tx, ports.timers, subject.id, {
          when: edit.after.when,
          before: edit.before.when,
        });
      }

      await tx.withdrawQuestions(subject);

      const changed = await readScheduleResult(tx, ports, {
        scheduleID: subject.id,
        when: edit.after.when,
        isHeld,
      });

      return done(changed);
    },
  };
}
