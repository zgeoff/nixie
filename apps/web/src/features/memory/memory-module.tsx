import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { MemoryPage } from './memory-page.tsx';
import { MemoryShownItems } from './memory-shown-items.tsx';
import { readMemorySearch } from './read-memory-search.ts';
import { useMemoryNotices } from './use-memory-notices.tsx';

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
  watches: [{ eventKindPrefix: 'memory.', operations: ['memory.notices', 'memory.recall'] }],
  erasingOperations: ['memory.forget'],
  shownItems: {
    namespace: 'memory',
    formatCount: (count) => (count === 1 ? '1 memory' : `${count} memories`),
    View: MemoryShownItems,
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
