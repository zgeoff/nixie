import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ScheduleTables } from './types.ts';

export const SCHEDULE_KINDS = {
  set: 'conversation.schedule-set',
  edited: 'conversation.schedule-edited',
  held: 'conversation.schedule-held',
  opened: 'conversation.schedule-opened',
  cancelled: 'conversation.schedule-cancelled',
} as const;

const setClear = z.object({ agentID: z.string() });
const heldClear = z.object({ reason: z.string() });

export const SCHEDULE_PROJECTION: Projection<ScheduleTables> = {
  name: 'schedules',
  version: 1,
  kinds: Object.values(SCHEDULE_KINDS),
  reset: async (db) => {
    await db.deleteFrom('conversation_schedules').execute();
  },
  apply: async (db, event) => {
    const update = () =>
      db.updateTable('conversation_schedules').where('schedule_id', '=', event.subject.id);

    await match(event.kind)
      .with(SCHEDULE_KINDS.set, () =>
        db
          .insertInto('conversation_schedules')
          .values({
            schedule_id: event.subject.id,
            agent_id: setClear.parse(event.clear).agentID,
            content_event_id: event.eventID,
            set_seq: event.seq,
            state: 'scheduled',
            reason: null,
          })
          .execute(),
      )
      .with(SCHEDULE_KINDS.edited, () =>
        update().set({ content_event_id: event.eventID }).execute(),
      )
      .with(SCHEDULE_KINDS.held, () =>
        update()
          .set({ state: 'held', reason: heldClear.parse(event.clear).reason })
          .execute(),
      )
      .with(SCHEDULE_KINDS.opened, () => update().set({ state: 'opened' }).execute())
      .with(SCHEDULE_KINDS.cancelled, () =>
        update().set({ state: 'cancelled', reason: null }).execute(),
      )
      .otherwise(() => null);
  },
  forget: async (db, event) => {
    await db
      .deleteFrom('conversation_schedules')
      .where('schedule_id', '=', event.subject.id)
      .execute();
  },
};
