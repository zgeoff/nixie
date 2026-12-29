import type { ReactNode } from 'react';
import { useState } from 'react';
import { FINISH_PATH } from '../../system/sign-in/constants.ts';
import { browserPush } from './browser-push.ts';
import { PermissionsPage } from './permissions-page.tsx';

const storageKey = 'nixie:permissions-seen';

interface FirstOpenProps {
  readonly children: ReactNode;
}

export function FirstOpen(props: FirstOpenProps): ReactNode {
  const [hasSeen, setSeen] = useState(() => {
    // A return from another service must finish before its code expires.
    if (globalThis.location.pathname === FINISH_PATH) {
      return true;
    }

    try {
      return localStorage.getItem(storageKey) !== null;
    } catch {
      return false;
    }
  });

  if (hasSeen) {
    return props.children;
  }

  return (
    <PermissionsPage
      push={browserPush}
      onContinue={() => {
        setSeen(true);

        try {
          localStorage.setItem(storageKey, 'yes');
        } catch {
          // A browser with no storage can remember the choice only until the page closes.
        }
      }}
    />
  );
}
