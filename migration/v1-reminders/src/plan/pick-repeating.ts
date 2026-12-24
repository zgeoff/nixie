import type { ReminderWhen } from '@heynixie/reminders';
import { scheduleSchema } from '@heynixie/timers';
import { pickWaitInput, readEpochOffsetMinutes } from '@heynixie/v1-tasks';
import type {
  ReminderRecords,
  RepeatingOccurrence,
  V1DefinitionRow,
  V1ReminderRow,
} from '../types.ts';
import { refuse } from './refuse.ts';
import type { Refused } from './refuse.ts';

const SHOWN_FIRES = 3;

export interface RepeatingFacts {
  readonly row: V1ReminderRow;
  readonly definition: V1DefinitionRow | undefined;
  readonly records: ReminderRecords;

  // the parsed trigger, which holds a schedule
  readonly trigger: unknown;

  // the zone v1 read a schedule of the owner's in
  readonly ownerZone: string | null;
  readonly nowMs: number;
  readonly label: string;
}

export interface Repeating {
  readonly when: ReminderWhen;
  readonly occurrence: RepeatingOccurrence;
}

// What an active repeating reminder goes on as. Its row, its newest record and its armed trigger must
// agree, because v2 counts its times from the trigger's own mark.
export function pickRepeating(facts: RepeatingFacts): Repeating | Refused {
  const row = facts.row;
  const definition = facts.definition;
  const label = facts.label;

  const fires = facts.records.fires.filter(
    (fact) => fact.definitionID === `reminder:${row.reminder_id}`,
  );

  const newestSequence = Math.max(
    facts.records.latest.get(row.reminder_id)?.sequence ?? 0,
    ...fires.map((fire) => fire.sequence),
  );

  if (row.updated_sequence !== newestSequence) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} was last updated at sequence ${row.updated_sequence}, but its newest record is ${newestSequence}. Start v1 once so its projections catch up.`,
    );
  }

  if (
    facts.records.cancels.has(row.reminder_id) ||
    definition === undefined ||
    definition.source_id !== 'schedule' ||
    definition.definition_hash !== row.reminder_hash ||
    definition.trigger !== row.trigger
  ) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} is active in v1, but it has a cancel record or its trigger is not armed. Restore the v1 data from a backup taken by v1, and import again.`,
    );
  }

  const when = pickSchedule(facts);

  if (when.kind === 'refused') {
    return when;
  }

  const hold = pickHold(definition);

  if (hold !== null && hold.untilMs <= facts.nowMs) {
    return refuse(
      'reminder-snooze-ended',
      `${label} was snoozed until ${new Date(hold.untilMs).toISOString()}, which passed after v1 stopped. Start v1 and let the reminder come, then stop v1, take a new fingerprint and import again.`,
    );
  }

  return {
    when: when.when,
    occurrence: {
      kind: 'repeating',
      afterMs: definition.after,
      hold,
      fires: fires
        .slice(-SHOWN_FIRES)
        .map((fire) => ({ atMs: fire.atMs, sequence: fire.sequence })),
    },
  };
}

type PickedSchedule = Refused | { readonly kind: 'picked'; readonly when: ReminderWhen };

function pickSchedule(facts: RepeatingFacts): PickedSchedule {
  const picked = pickWaitInput(facts.trigger, {
    userZone: facts.ownerZone ?? 'UTC',
    epochOffsetMinutes: readEpochOffsetMinutes(facts.trigger, facts.ownerZone),
  });

  const parsed =
    picked.kind === 'input' && picked.input.on === 'time.repeats'
      ? scheduleSchema.safeParse(picked.input.match.schedule)
      : null;

  if (parsed?.success === true) {
    return { kind: 'picked', when: { schedule: parsed.data } };
  }

  const reason = picked.kind === 'unrepresentable' ? picked.reason : 'v2 cannot read its schedule';

  return refuse(
    'reminder-schedule-unsupported',
    `${facts.label} can't repeat in v2: ${reason}. Give it another schedule in v1, or cancel it there, then stop v1, take a new fingerprint and import again.`,
  );
}

// v1 heeds a hold only on a slot it has not handled yet.
function pickHold(definition: V1DefinitionRow): RepeatingOccurrence['hold'] {
  return definition.hold_slot === null ||
    definition.hold_until === null ||
    definition.hold_slot <= definition.after
    ? null
    : { slotMs: definition.hold_slot, untilMs: definition.hold_until };
}
