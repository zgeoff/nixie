import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { MEMORY_READS } from './constants.ts';
import { describeMemoryCitations } from './describe-memory-citations.ts';
import { MemoryPage } from './memory-page.tsx';
import { readMemorySearch } from './read-memory-search.ts';
import { ShownMemories } from './shown-memories.tsx';
import { useMemoryNotices } from './use-memory-notices.tsx';

export const memoryModule: WebModule = {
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

    // A forget of a source changes what an item shows of it.
    { eventKindPrefix: 'events.erased', operations: MEMORY_READS },
  ],
  describeForget: describeMemoryCitations,
  erasingOperations: ['memory.forget'],
  shownItems: {
    namespace: 'memory',
    formatCount: (count) => (count === 1 ? '1 memory' : `${count} memories`),
    View: ShownMemories,
  },
  useTimelineNotes: useMemoryNotices,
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
