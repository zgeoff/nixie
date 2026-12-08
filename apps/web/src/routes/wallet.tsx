import { createFileRoute, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SignedInPage } from '../components/signed-in-page';
import { readRouteSession } from '../conversation/read-route-session';
import { FeatureGate } from '../features/feature-gate';
import { WalletPage } from '../wallet/wallet-page';

export const Route = createFileRoute('/wallet')({
  component: Wallet,
  loader: (options) => readRouteSession(options.context),
});

function Wallet(): ReactNode {
  const data = Route.useLoaderData();
  const router = useRouter();

  return (
    <SignedInPage
      onRefresh={() => {
        void router.invalidate();
      }}
      session={data.session}
    >
      <FeatureGate feature="wallet">
        <WalletPage />
      </FeatureGate>
    </SignedInPage>
  );
}
