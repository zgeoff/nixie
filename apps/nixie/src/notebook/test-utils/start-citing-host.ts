import { conversation } from '@heynixie/conversation';
import { EVENTS_OWNER } from '@heynixie/events';
import { listOperations } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createReminders } from '@heynixie/reminders';
import { createRules } from '@heynixie/rules';
import { buildNixieConsent } from '../../start/build-nixie-consent.ts';
import { buildNixieServices } from '../../start/build-nixie-services.ts';
import type { Actors } from '../../start/types.ts';
import { buildNixieNotebook } from '../build-nixie-notebook.ts';

export interface CitingHostOptions {
  readonly startMs: number;
}

// The notebook beside the conversation and the reminders as the distribution wires them, under its
// rules policy and actor roles, on the kernel's test host, so a test can read the IDs of the events
// a note cites from the log. No client operation returns the event ID of a message or a reminder.
export async function startCitingHost(options: CitingHostOptions) {
  const inbox = conversation();

  const reminding = createReminders({
    deliver: inbox.deliverFrom('reminders'),
    readZone: () => 'UTC',
    seesAll: (actor) => actor.id === 'owner',
  });

  const ruling = createRules({ maxMandateHours: 24 });

  const features = [
    ruling.feature,
    reminding.feature,
    inbox.feature,
    buildNixieNotebook({ assistantActorID: 'assistant' }),
  ];

  const services = buildNixieServices('UTC', null);

  // Each test actor's ID is its role, so the installation keeps these.
  const actors: Actors = {
    owner: { id: 'owner', label: 'you' },
    assistant: { id: 'assistant', label: 'the assistant' },
    host: { id: 'host', label: 'the host' },
    'sign-in': { id: 'sign-in', label: 'sign-in' },
  };

  const testHost = await startTestHost({
    features,
    services,
    policy: ruling.policy(
      buildNixieConsent(
        actors,
        () => 'UTC',
        () => listOperations(features, services),
        {
          readShortID: () => Promise.resolve(null),
          isBrought: () => false,
        },
      ),
    ),
    actors: Object.values(actors),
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
