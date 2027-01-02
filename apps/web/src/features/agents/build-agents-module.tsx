import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { AgentsPage } from './agents-page.tsx';
import type { AgentSources } from './types.ts';
import { useThreadAgents } from './use-thread-agents.ts';

export function buildAgentsModule(sources: AgentSources): WebModule<'agents'> {
  return {
    name: 'agents',
    nav: [{ label: 'Agents', to: '/agents' }],
    needs: ['agents.list'],
    useThreadAgents,
    routes: (root) => [
      createRoute({
        getParentRoute: () => root,
        path: '/agents',
        component: () => <AgentsPage sources={sources} />,
      }),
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
}
