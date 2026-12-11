import { createFileRoute, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SignedInPage } from '../components/signed-in-page';
import { FinishConnectionPage } from '../connection/finish-connection-page';
import { readRouteSession } from '../conversation/read-route-session';
import { FeatureGate } from '../features/feature-gate';

export const Route = createFileRoute('/settings/connections/finish')({
  component: FinishConnection,
  loader: (options) => readRouteSession(options.context, []),
});

function FinishConnection(): ReactNode {
  const data = Route.useLoaderData();
  const router = useRouter();

  return (
    <SignedInPage
      onRefresh={() => {
        void router.invalidate();
      }}
      session={data.session}
    >
      <FeatureGate feature="google">
        <FinishConnectionPage />
      </FeatureGate>
    </SignedInPage>
  );
}
