import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { ReadAct, WebModule } from '../../system/modules/types.ts';
import { TriggersPage } from './triggers-page.tsx';

export const triggersModule: WebModule<'triggers' | 'threads'> = {
  name: 'triggers',
  nav: [{ label: 'Triggers', to: '/triggers' }],
  needs: ['threads.list-waits'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/triggers', component: TriggersPage }),
  ],
  watches: [
    { eventKindPrefix: 'threads.wait', operations: ['threads.list-waits'] },

    // a skip, a postpone and a change of your zone each move a next time
    { eventKindPrefix: 'timers.repeat-', operations: ['threads.list-waits'] },

    // a forget erases what a trigger waits for, or its note, with no event of its own
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['threads.'],
      operations: ['threads.list-waits'],
    },
  ],
  agentRetirement: {
    operation: 'threads.list-waits',
    label: 'Triggers to stop',
    read: readAgentTriggers,
  },
};

// The triggers that wake this agent alone, which its retirement stops. A whole thread's trigger
// stands.
async function readAgentTriggers(read: ReadAct, agentID: string) {
  const triggers = await read('threads.list-waits', {});

  return triggers.flatMap((trigger) =>
    trigger.on !== null && trigger.agentID === agentID
      ? [{ id: trigger.triggerID, text: trigger.note ?? trigger.waitsFor ?? trigger.on }]
      : [],
  );
}
