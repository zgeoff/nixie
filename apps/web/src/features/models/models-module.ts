import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { AccountControls } from './account-controls.tsx';
import { AccountPicker } from './account-picker.tsx';
import { ModelsPage } from './models-page.tsx';
import { ProvidersPage } from './providers-page.tsx';
import { readModelInspection } from './read-model-inspection.ts';
import { readProvidersSearch } from './read-providers-search.ts';
import { RequestCopy } from './request-copy.tsx';
import { ThreadModelPicker } from './thread-model-picker.tsx';

export const modelsModule: WebModule<'models'> = {
  name: 'models',
  nav: [{ label: 'Models', to: '/models' }],
  settings: { label: 'Model providers', to: '/model-providers' },
  needs: ['models.read'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/models', component: ModelsPage }),
    createRoute({
      getParentRoute: () => root,
      path: '/model-providers',
      validateSearch: readProvidersSearch,
      component: ProvidersPage,
    }),
  ],
  watches: [
    {
      eventKindPrefix: 'models.',
      operations: ['models.read', 'models.read-sign-in', 'models.read-copies'],
    },
    { eventKindPrefix: 'models.settings-changed', operations: ['models.list'] },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['models.settings'],
      operations: ['models.list'],
    },

    // a plan's sign-in ends in the vault
    { eventKindPrefix: 'secrets.', operations: ['models.read'] },
  ],
  AccountControls,
  AccountPicker,
  accountRead: {
    operation: 'models.read',
    events: ['models.account-', 'models.use-', 'models.catalogue', 'secrets.'],
  },
  ModelRequest: RequestCopy,
  ThreadModelPicker,
  readModelInspection,
  shouldRefreshInspection: (event) =>
    event.eventKind === 'models.copy-dropped' || event.eventKind === 'models.copy-removed',
};
