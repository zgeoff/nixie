import type { WebModule } from '../../system/modules/types.ts';

// Agents act under labels of their own, which each page that says who did something reads from the
// kernel's actors and keeps while it is open. Only an event of agents says that a label changed.
export const agentsModule: WebModule<'agents'> = {
  name: 'agents',
  erasingOperations: ['agents.forget'],
  watches: [
    { eventKindPrefix: 'agents.', operations: ['kernel.actors'] },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['agents.'],
      operations: ['kernel.actors'],
    },
  ],
};
