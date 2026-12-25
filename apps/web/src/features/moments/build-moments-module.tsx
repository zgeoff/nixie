import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../system/modules/types.ts';
import { MOMENT_SUBJECT_TYPE } from './constants.ts';
import { describeMomentForget } from './describe-moment-forget.ts';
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

      // a forgotten message or tool use leaves a gap in each moment that has it, and a forgotten
      // memory leaves the search for one to link
      {
        eventKindPrefix: 'events.erased',
        operations: ['moments.find', 'moments.read', 'moments.find-items'],
      },
    ],
    subjects: { types: [MOMENT_SUBJECT_TYPE], name: nameMomentSubject },

    // Runs only when nixie couldn't say what goes. A moment that changed since it was kept is then
    // refused as stale, so nothing that you didn't see is forgotten.
    forgets: (subject) => ({
      operation: 'moments.forget',
      input: { momentID: subject.id, version: 1 },
    }),
    describeForget: (subject, read) =>
      describeMomentForget(subject, read, options.memory?.type ?? null),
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
      component: () => <MomentRoute memory={memory} />,
    }),
  ];
}

function MomentsRoute(): ReactNode {
  const navigate = useNavigate();
  const search = readMomentsSearch(useSearch({ strict: false }));

  return (
    <MomentsPage
      key={JSON.stringify(search)}
      onSearch={(next) => {
        void navigate({ to: '/moments', search: next });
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
