import type { Clock } from '@heynixie/clock';
import { withTrackedWork } from '@heynixie/clock';
import type { Kysely } from 'kysely';
import type { Actor } from 'xstate';
import { createActor, toPromise } from 'xstate';
import { readArmedDefinitions } from '../arm/read-armed-definitions';
import type { ReadZone, ScheduleTriggerEvent, TriggerContext, TriggerSource } from '../types';
import { pickScheduleEvent } from './pick-schedule-event';
import { scheduleSourceMachine } from './schedule-source-machine';

export interface ScheduleSourceInput {
  readonly db: Kysely<unknown>;
  readonly clock: Clock;
  readonly readZone: ReadZone;
  readonly conversationClockMs?: number;

  // Null suspends conversation schedules. On restart check the effective due time,
  // including a snooze, before delivering a late slot.
  readonly readConversationOffAt?: ((dueMs: number) => Promise<boolean>) | null;

  // the time of the newest owner message, or null when there is none
  readonly readLastMessageAt: () => Promise<number | null>;
}

const scheduleTickMs = 20_000;

// The source of `schedule` and `at` triggers. It holds nothing between ticks but its count of failed
// ticks: each tick reads the armed rows and builds each event from them.
export function buildScheduleSource(input: ScheduleSourceInput): TriggerSource {
  let actor: Actor<typeof scheduleSourceMachine> | null = null;

  return {
    id: 'schedule',
    kind: 'schedule',
    start: (context) => {
      context.reportHealth('running');

      actor = createActor(scheduleSourceMachine, {
        input: {
          runTick: () => withTrackedWork(() => runScheduleTick(input, context)),
          sleep: (signal) => input.clock.sleep(scheduleTickMs, signal),
          reportHealth: context.reportHealth,
          signal: context.signal,
        },
      });

      actor.start();

      return Promise.resolve();
    },
    stop: async () => {
      if (actor === null) {
        return;
      }

      if (actor.getSnapshot().status === 'active') {
        actor.send({ type: 'stop' });
      }

      await toPromise(actor);
    },
  };
}

async function runScheduleTick(input: ScheduleSourceInput, context: TriggerContext): Promise<void> {
  const rows = await readArmedDefinitions(input.db, 'schedule');

  const nowMs = input.clock.now();

  const lastMessageAtMs = await input.readLastMessageAt();

  const events: ScheduleTriggerEvent[] = [];

  for (const row of rows) {
    if (row.target === 'conversation' && input.readConversationOffAt === null) {
      continue;
    }

    const zoneName = 'at' in row.trigger ? 'owner' : row.trigger.schedule.zone;

    const zone = await input.readZone(zoneName);

    const event = pickScheduleEvent({ row, zone, nowMs, lastMessageAtMs });

    if (event === null) {
      continue;
    }

    const slotMs = Date.parse(event.scheduledFor);
    const dueMs = row.hold?.slot === slotMs ? row.hold.until : slotMs;
    const skip = row.target === 'conversation' ? await input.readConversationOffAt?.(dueMs) : false;
    const delivery = skip === true ? { ...event, skip: 'feature_off' as const } : event;

    events.push(delivery);
  }

  const intervalMs = input.conversationClockMs;

  if (events.length > 0 || intervalMs !== undefined) {
    await context.deliver({
      cursor: null,
      events,
      ...(intervalMs === undefined
        ? {}
        : { conversationClock: { intervalMs, zone: await input.readZone('owner') } }),
    });
  }
}
