import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import { createElement } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { ENTRY_SUBJECT_TYPE, GROUP_SUBJECT_TYPE } from './constants.ts';
import { lockTapOpener } from './lock-tap-opener.ts';
import { nameVaultSubject } from './name-vault-subject.ts';
import { readPasskeyNote } from './read-passkey-note.tsx';
import type { VaultModuleOptions } from './types.ts';
import { VaultPage } from './vault-page.tsx';

// The page of your accounts, cards and locks, and what opens a locked secret when you tap your passkey.
export function buildVaultModule(options: VaultModuleOptions): WebModule<'vault'> {
  return {
    name: 'vault',
    nav: [{ label: 'Vault', to: '/vault' }],
    needs: ['vault.read-entries'],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/vault',
        component: () => createElement(VaultPage, options),
      }),
    ],
    watches: [
      { eventKindPrefix: 'vault.', operations: ['vault.read-entries', 'vault.read-lock'] },
      {
        eventKindPrefix: 'events.erased',
        subjectPrefixes: ['vault.'],
        operations: ['vault.read-entries'],
      },
    ],
    subjects: { types: [ENTRY_SUBJECT_TYPE, GROUP_SUBJECT_TYPE], name: nameVaultSubject },
    forgets: (subject) => ({ operation: 'vault.forget', input: { entryID: subject.id } }),
    erasingOperations: ['vault.forget'],
    tapOpener: lockTapOpener,
    readPasskeyNote,
  };
}

export const vaultModule = buildVaultModule({});
