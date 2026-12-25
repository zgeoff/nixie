import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { InstructionsPage } from './instructions-page.tsx';
import { isEditInput } from './is-edit-input.ts';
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
      operations: [
        'instructions.list',
        'instructions.read',
        'instructions.preview',
        'instructions.versions',
      ],
    },
  ],
  followedLine: {
    operation: 'instructions.edit',
    label: 'Safety',
    readLine: async (input, read) => {
      if (!isEditInput(input)) {
        throw new Error('the action holds no edit of a prompt');
      }

      const preview = await read('instructions.preview', input);

      return preview.safety;
    },
  },
  subjects: { types: ['instructions.prompt'], name: nameInstructionsSubject },
};
