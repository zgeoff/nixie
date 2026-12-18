import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { buildIdleConversation } from '@heynixie/conversation/test-utils';
import { EVENTS_OWNER } from '@heynixie/events';
import { listOperations } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { notebook } from '@heynixie/notebook';
import { rules } from '@heynixie/rules';
import { timers } from '@heynixie/timers';
import { buildNixieReminders } from '../../reminders/build-nixie-reminders.ts';
import { buildNixieConsent } from '../../start/build-nixie-consent.ts';

export interface CitingHostOptions {
  readonly startMs: number;
}

// The notebook beside the conversation and the reminders as the distribution wires them, under its
// rules policy and actor roles, on the kernel's test host, so a test can read the IDs of the events
// a note cites from the log. No client operation returns the event ID of a message or a reminder.
export async function startCitingHost(options: CitingHostOptions) {
  const idle = buildIdleConversation();

  const wired = buildNixieReminders({
    homeThreadID: CONVERSATION_THREAD_ID,
    seesAll: (actor) => actor.id === 'owner',
  });

  const ruling = rules();

  const features = [
    ruling.feature,
    ...wired.features,
    idle.talk.feature,
    notebook({ assistantActorID: 'assistant' }),
  ];

  const actors = {
    owner: { id: 'owner', label: 'you' },
    host: { id: 'host', label: 'the host' },
  };

  const operations = () => listOperations(features, idle.services);
  const consent = buildNixieConsent({ actors, operations, readZone: () => 'UTC' });

  const testHost = await startTestHost({
    features,
    services: [...idle.services, timers()],
    policy: ruling.policy(consent),
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
      { id: 'host', label: 'the host' },
      { id: 'sign-in', label: 'sign-in' },
    ],
    startMs: options.startMs,
  });

  return {
    clock: testHost.clock,
    you: testHost.capability(),
    runScheduler: () => testHost.runWorker('timers.due-timers'),

    // The ID of each event of one kind, oldest first.
    readEventIDs: async (kind: string) => {
      const rows = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', kind)
          .orderBy('seq')
          .execute(),
      );

      return rows.map((row) => row.event_id);
    },
  };
}
