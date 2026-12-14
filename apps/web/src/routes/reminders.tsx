import { createFileRoute, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ReminderList } from '../components/reminder-list';
import { SignedInPage } from '../components/signed-in-page';
import { readRouteSession } from '../conversation/read-route-session';
import { FeatureGate } from '../features/feature-gate';

export const Route = createFileRoute('/reminders')({
  component: Reminders,
  loader: (options) => readRouteSession(options.context),
});

function Reminders(): ReactNode {
  const data = Route.useLoaderData();
  const router = useRouter();

  return (
    <SignedInPage
      onRefresh={() => {
        void router.invalidate();
      }}
      session={data.session}
    >
      <FeatureGate feature="reminders">
        <ReminderList />
      </FeatureGate>
    </SignedInPage>
  );
}
