import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { AgentsPage } from './agents-page.tsx';
import { useThreadAgents } from './use-thread-agents.ts';

export const agentsModule: WebModule<'agents'> = {
  name: 'agents',
  nav: [{ label: 'Agents', to: '/agents' }],
  needs: ['agents.list'],
  useThreadAgents,
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/agents', component: AgentsPage }),
  ],
  watches: [
    { eventKindPrefix: 'kernel.question-', operations: ['agents.list'] },
    {
      eventKindPrefix: 'agents.',

      // an agent's tools and accounts decide whether a thread's trigger can fire
      operations: ['agents.list', 'kernel.actors', 'threads.list-waits'],
    },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['agents.'],
      operations: ['agents.list', 'kernel.actors'],
    },
  ],
};
