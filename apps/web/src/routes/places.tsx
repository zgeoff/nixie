// oxlint-disable zgeoff/file-named-for-export -- TanStack Router builds the route from this file path and its Route export

import { Link, createFileRoute, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SignedInPage } from '../components/signed-in-page';
import { readRouteSession, routeDataStaleTimeMs } from '../conversation/read-route-session';
import { PlacePage } from '../place/place-page';
import { css } from '../styled-system/css';

export const Route = createFileRoute('/places')({
  component: Places,
  loader: (options) =>
    readRouteSession(options.context, [
      () =>
        options.context.queryClient.query({
          ...options.context.queryUtils.places.list.queryOptions(),
          staleTime: routeDataStaleTimeMs,
        }),
    ]),
});

function Places(): ReactNode {
  const data = Route.useLoaderData();
  const router = useRouter();

  return (
    <SignedInPage
      onRefresh={() => {
        void router.invalidate();
      }}
      session={data.session}
    >
      <PlacePage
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
