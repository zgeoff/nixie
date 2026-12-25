import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { lockTapOpener } from './lock-tap-opener.ts';
import { LockedSecretsPage } from './locked-secrets-page.tsx';
import { readPasskeyNote } from './read-passkey-note.tsx';

// The page that sets up your locks, and what opens a locked secret when you tap your passkey.
export const vaultModule: WebModule<'vault'> = {
  name: 'vault',
  nav: [{ label: 'Locked secrets', to: '/locked-secrets' }],
  needs: ['vault.set-up-lock'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/locked-secrets',
      component: LockedSecretsPage,
    }),
  ],
  tapOpener: lockTapOpener,
  readPasskeyNote,
};
