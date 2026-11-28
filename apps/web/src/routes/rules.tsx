// oxlint-disable zgeoff/file-named-for-export -- TanStack Router builds the route from this file path and its Route export

import { Link, createFileRoute, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SignedInPage } from '../components/signed-in-page';
import { readRouteSession, routeDataStaleTimeMs } from '../conversation/read-route-session';
import { RulePage } from '../rule/rule-page';
import { css } from '../styled-system/css';

export const Route = createFileRoute('/rules')({
  component: Rules,
  loader: (options) =>
    readRouteSession(options.context, [
      () =>
        options.context.queryClient.query({
          ...options.context.queryUtils.rules.listConflicts.queryOptions(),
          staleTime: routeDataStaleTimeMs,
        }),
    ]),
});

function Rules(): ReactNode {
  const data = Route.useLoaderData();
  const router = useRouter();

  return (
    <SignedInPage
      onRefresh={() => {
        void router.invalidate();
      }}
      session={data.session}
    >
      <RulePage
        navigation={
          <Link className={link} to="/proposals">
            Approvals
          </Link>
        }
      />
    </SignedInPage>
  );
}

const link = css({ color: 'link', textDecoration: 'underline' });
