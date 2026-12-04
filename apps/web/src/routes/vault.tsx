import { createFileRoute, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SignedInPage } from '../components/signed-in-page';
import { readRouteSession } from '../conversation/read-route-session';
import { FeatureGate } from '../features/feature-gate';
import { VaultPage } from '../vault/vault-page';

export const Route = createFileRoute('/vault')({
  component: Vault,
  loader: (options) => readRouteSession(options.context),
});

function Vault(): ReactNode {
  const data = Route.useLoaderData();
  const router = useRouter();

  return (
    <SignedInPage
      onRefresh={() => {
        void router.invalidate();
      }}
      session={data.session}
    >
      <FeatureGate feature="vault">
        <VaultPage />
      </FeatureGate>
    </SignedInPage>
  );
}
