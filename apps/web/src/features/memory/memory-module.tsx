import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { ShownItemsProps, WebModule } from '../../system/modules/types.ts';
import { MEMORY_READS } from './constants.ts';
import { MemoryPage } from './memory-page.tsx';
import { readMemorySearch } from './read-memory-search.ts';
import { ShownMemoryList } from './shown-memory-list.tsx';
import { useMemoryNotes } from './use-memory-notes.tsx';

export const memoryModule: WebModule<'memory'> = {
  name: 'memory',
  nav: [{ label: 'Memory', to: '/memory' }],
  needs: ['memory.recall'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/memory',
      validateSearch: readMemorySearch,
      component: MemoryRoute,
    }),
  ],
  watches: [
    { eventKindPrefix: 'memory.', operations: MEMORY_READS },
    { eventKindPrefix: 'agent.turn-ended', operations: ['agent.turns'] },

    // A forget of a source changes what an item shows of it.
    // A cited source can belong to any feature.
    {
      eventKindPrefix: 'events.erased',
      operations: ['memory.recall', 'memory.list', 'memory.notices'],
    },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['memory.item'],
      operations: ['memory.list-unused', 'memory.read-versions'],
    },
  ],
  erasingOperations: ['memory.forget'],
  shownItems: {
    namespace: 'memory',
    formatCount: (count) => (count === 1 ? '1 memory' : `${count} memories`),
    View: MemoryShownItems,
  },
  useTimelineNotes: useMemoryNotes,
};

function MemoryRoute(): ReactNode {
  const navigate = useNavigate();

  return (
    <MemoryPage
      onSearch={(search) => {
        void navigate({ to: '/memory', search });
      }}
      search={readMemorySearch(useSearch({ strict: false }))}
    />
  );
}

function MemoryShownItems(props: ShownItemsProps): ReactNode {
  return (
    <ShownMemoryList
      threadID={props.threadID}
      untilMs={props.untilMs}
      versions={props.items.map((item) => ({ itemID: item.id, version: item.version }))}
    />
  );
}
