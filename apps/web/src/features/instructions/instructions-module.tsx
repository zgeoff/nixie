import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { InstructionsPage } from './instructions-page.tsx';
import { isEditInput } from './is-edit-input.ts';
import { nameInstructionsSubject } from './name-instructions-subject.ts';

const PROMPT_READS = [
  'instructions.list',
  'instructions.read',
  'instructions.preview',
  'instructions.versions',
  'instructions.render',
] as const;

export const instructionsModule: WebModule<'instructions'> = {
  name: 'instructions',
  nav: [{ label: 'Instructions', to: '/instructions' }],
  needs: ['instructions.list', 'instructions.read', 'instructions.versions'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/instructions',
      component: InstructionsRoute,
      validateSearch: readInstructionsSearch,
    }),
  ],
  watches: [
    { eventKindPrefix: 'instructions.', operations: PROMPT_READS },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['instructions.'],
      operations: PROMPT_READS,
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

function InstructionsRoute(): ReactNode {
  const navigate = useNavigate();
  const search = readInstructionsSearch(useSearch({ strict: false }));

  return (
    <InstructionsPage
      agentID={search.agentID}
      onAgentChange={(agentID) => {
        void navigate({ to: '/instructions', search: { agentID }, replace: true });
      }}
    />
  );
}

function readInstructionsSearch(search: unknown) {
  const agentID = pickField(search, 'agentID');

  return typeof agentID === 'string' ? { agentID } : {};
}
