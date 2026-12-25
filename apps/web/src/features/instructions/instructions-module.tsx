import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { InstructionsPage } from './instructions-page.tsx';
import { nameInstructionsSubject } from './name-instructions-subject.ts';

export const instructionsModule: WebModule<'instructions'> = {
  name: 'instructions',
  nav: [{ label: 'Instructions', to: '/instructions' }],
  needs: ['instructions.list', 'instructions.read', 'instructions.versions'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/instructions', component: InstructionsPage }),
  ],
  watches: [
    {
      eventKindPrefix: 'instructions.',
      operations: ['instructions.list', 'instructions.read', 'instructions.versions'],
    },
  ],
  subjects: { types: ['instructions.prompt'], name: nameInstructionsSubject },
};
