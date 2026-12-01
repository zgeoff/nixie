import { Link, createFileRoute, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SignedInPage } from '../components/signed-in-page';
import { readRouteSession, routeDataStaleTimeMs } from '../conversation/read-route-session';
import { NoticePage } from '../push/notice-page';
import { css } from '../styled-system/css';

export const Route = createFileRoute('/notices')({
  component: Notices,
  loader: (options) =>
    readRouteSession(options.context, [
      () =>
        options.context.queryClient.query({
          ...options.context.queryUtils.push.readKey.queryOptions(),
          staleTime: routeDataStaleTimeMs,
        }),
    ]),
});

function Notices(): ReactNode {
  const data = Route.useLoaderData();
  const router = useRouter();

  return (
    <SignedInPage
      onRefresh={() => {
        void router.invalidate();
      }}
      session={data.session}
    >
      <NoticePage
        navigation={
          <Link className={link} to="/proposals">
            Proposals
          </Link>
        }
      />
    </SignedInPage>
  );
}

const link = css({ color: 'link', textDecoration: 'underline' });
