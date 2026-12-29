import { useLocation } from '@tanstack/react-router';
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
  const isFinishing = useLocation({ select: (location) => location.pathname === FINISH_PATH });

  const [hasSeen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(storageKey) !== null;
    } catch {
      return false;
    }
  });

  if (hasSeen || isFinishing) {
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
