import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { WebSearchPage } from './web-search-page.tsx';

export const webPagesModule: WebModule<'web'> = {
  name: 'web',
  nav: [{ label: 'Web search', to: '/web-search' }],
  needs: ['web.connection'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/web-search', component: WebSearchPage }),
  ],

  // the key is a kept secret
  watches: [{ eventKindPrefix: 'secrets.', operations: ['web.connection'] }],
};
