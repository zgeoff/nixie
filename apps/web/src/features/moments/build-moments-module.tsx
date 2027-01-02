import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE, MOMENT_SUBJECT_TYPE } from './constants.ts';
import { MomentPage } from './moment-page.tsx';
import { MomentsPage } from './moments-page.tsx';
import { nameMomentSubject } from './name-moment-subject.ts';
import { readMomentsSearch } from './read-moments-search.ts';
import type { LinkedMemory } from './types.ts';
import { useMomentNotices } from './use-moment-notices.tsx';

export interface MomentsModuleOptions {
  // null in an app without memory
  readonly memory: LinkedMemory | null;
}

export function buildMomentsModule(options: MomentsModuleOptions): WebModule<'moments'> {
  return {
    name: 'moments',
    nav: [{ label: 'Moments', to: '/moments' }],
    needs: ['moments.find', 'moments.read'],
    routes: (root) => buildMomentsRoutes(root, options.memory),
    watches: [
      { eventKindPrefix: 'moments.', operations: ['moments.find', 'moments.read'] },

      {
        eventKindPrefix: 'events.erased',
        subjectPrefixes: [MOMENT_SUBJECT_TYPE],
        operations: ['moments.find', 'moments.read'],
      },

      // Messages are read by reference. The moment keeps its own copy of each tool result.
      {
        eventKindPrefix: 'events.erased',
        subjectPrefixes: [MESSAGE_SUBJECT_TYPE, 'moments.tool-use'],
        operations: ['moments.read'],
      },
      ...(options.memory === null
        ? []
        : [
            {
              eventKindPrefix: 'events.erased' as const,
              subjectPrefixes: [options.memory.type],
              operations: ['moments.read', 'moments.find-items'] as const,
            },
          ]),
    ],
    subjects: { types: [MOMENT_SUBJECT_TYPE], name: nameMomentSubject },

    erasingOperations: ['moments.forget'],
    useTimelineNotes: useMomentNotices,
  };
}

function buildMomentsRoutes(root: AnyRoute, memory: LinkedMemory | null): readonly AnyRoute[] {
  return [
    createRoute({
      getParentRoute: () => root,
      path: '/moments',
      validateSearch: readMomentsSearch,
      component: MomentsRoute,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/moments/$momentID',
      validateSearch: readMomentsSearch,
      component: () => <MomentRoute memory={memory} />,
    }),
  ];
}

function MomentsRoute(): ReactNode {
  const navigate = useNavigate();
  const search = readMomentsSearch(useSearch({ strict: false }));

  return (
    <MomentsPage
      onSearch={(next) => {
        const replace =
          search.query !== undefined &&
          next.query !== undefined &&
          search.retired === next.retired &&
          search.whose === next.whose;

        void navigate({ to: '/moments', search: next, replace, resetScroll: false });
      }}
      search={search}
    />
  );
}

interface MomentRouteProps {
  readonly memory: LinkedMemory | null;
}

function MomentRoute(props: MomentRouteProps): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const momentID = params['momentID'];

  invariant(momentID !== undefined, 'the moment route names a moment');

  return <MomentPage key={momentID} memory={props.memory} momentID={momentID} />;
}
