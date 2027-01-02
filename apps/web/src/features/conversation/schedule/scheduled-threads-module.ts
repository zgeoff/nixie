import type { InputOf } from '@heynixie/contract';
import { createRoute } from '@tanstack/react-router';
import type { ReadAct, WebModule } from '../../../system/modules/types.ts';
import { SCHEDULED_THREADS_MODULE, SCHEDULED_THREADS_PATH } from './constants.ts';
import { ScheduleAgent } from './schedule-agent.tsx';
import { ScheduledThreadsRoute } from './scheduled-threads-route.tsx';
import { UpcomingThreads } from './upcoming-threads.tsx';

export const scheduledThreadsModule: WebModule<'scheduled-threads' | 'conversation' | 'timers'> = {
  name: SCHEDULED_THREADS_MODULE,
  Glance: UpcomingThreads,
  approval: {
    operation: 'conversation.schedule',
    label: 'Agent',
    Field: ScheduleAgent,
    preview: (fields) => {
      const message = fields.find((field) => field.label === 'Message');
      const when = fields.find((field) => field.label === 'When');

      if (
        message === undefined ||
        !('value' in message) ||
        when === undefined ||
        !('value' in when)
      ) {
        return null;
      }

      const words = message.value.trim();
      const preview = words.length > 96 ? `${words.slice(0, 96)}…` : words;

      return `Schedule “${preview}” for ${when.value}`;
    },
  },
  needs: ['conversation.list-schedules'],
  routes: (root) => [
    createRoute({
      getParentRoute: () => root,
      path: SCHEDULED_THREADS_PATH,
      validateSearch: (search: Record<string, unknown>) => {
        const schedule = search['schedule'];

        return typeof schedule === 'string' && schedule !== '' ? { schedule } : {};
      },
      component: ScheduledThreadsRoute,
    }),
  ],
  watches: [
    { eventKindPrefix: 'conversation.schedule-', operations: ['conversation.list-schedules'] },
    { eventKindPrefix: 'timers.repeat-armed', operations: ['conversation.list-schedules'] },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['conversation.schedule'],
      operations: ['conversation.list-schedules'],
    },
  ],
  agentRetirement: {
    operation: 'conversation.list-schedules',
    label: 'Scheduled threads to cancel',
    read: readAgentSchedules,
  },
};

async function readAgentSchedules(read: ReadAct, agentID: string) {
  const items = [];
  let cursor: string | null = null;

  do {
    const input: InputOf<'conversation.list-schedules'> = cursor === null ? {} : { cursor };

    const page = await read('conversation.list-schedules', input);

    items.push(
      ...page.items
        .filter(
          (item) =>
            item.agentID === agentID && (item.state === 'scheduled' || item.state === 'held'),
        )
        .map((item) => ({ id: item.scheduleID, text: item.message })),
    );

    cursor = page.next;
  } while (cursor !== null);

  return items;
}
