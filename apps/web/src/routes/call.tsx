import { createFileRoute, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { CallScreen } from '../call/call-screen';
import { SignedInPage } from '../components/signed-in-page';
import { readRouteSession } from '../conversation/read-route-session';
import { FeatureGate } from '../features/feature-gate';

interface CallSearch {
  // the call that a ring's link asks this device to answer
  readonly ring?: string;
}

export const Route = createFileRoute('/call')({
  component: Call,
  validateSearch: (search: Record<string, unknown>): CallSearch =>
    typeof search['ring'] === 'string' ? { ring: search['ring'] } : {},
  loader: (options) => readRouteSession(options.context),
});

function Call(): ReactNode {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const router = useRouter();

  return (
    <SignedInPage
      onRefresh={() => {
        void router.invalidate();
      }}
      session={data.session}
    >
      <FeatureGate feature="voice">
        <CallScreen {...(search.ring === undefined ? {} : { ring: search.ring })} />
      </FeatureGate>
    </SignedInPage>
  );
}
