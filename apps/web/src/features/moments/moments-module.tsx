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
import { useMomentNotices } from './use-moment-notices.tsx';

export const momentsModule: WebModule = {
  name: 'moments',
  nav: [{ label: 'Moments', to: '/moments' }],
  needs: ['moments.find', 'moments.read'],
  routes: buildMomentsRoutes,
  watches: [
    { eventKindPrefix: 'moments.', operations: ['moments.find', 'moments.read'] },

    // a forgotten message or tool use leaves a gap in each moment that has it
    { eventKindPrefix: 'events.erased', operations: ['moments.find', 'moments.read'] },
  ],
  subjects: { types: [MOMENT_SUBJECT_TYPE], name: nameMomentSubject },
  describeForget: describeMomentForget,
  erasingOperations: ['moments.forget'],
  useTimelineNotes: useMomentNotices,
};

function buildMomentsRoutes(root: AnyRoute): readonly AnyRoute[] {
  return [
    createRoute({
      getParentRoute: () => root,
      path: '/moments',
      validateSearch: readMomentsSearch,
      component: MomentsRoute,
    }),
    createRoute({ getParentRoute: () => root, path: '/moments/$momentID', component: MomentRoute }),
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

function MomentRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const momentID = params['momentID'];

  invariant(momentID !== undefined, 'the moment route names a moment');

  return <MomentPage key={momentID} momentID={momentID} />;
}
