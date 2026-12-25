import type { ReactNode } from 'react';
import { useState } from 'react';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import { BackupNotice } from '../backup-notice.tsx';
import { ForgetBackupLine } from '../forget-backup-line.tsx';

// A page that has read the backups before you forget anything on it.
export function TestForgetPage(): ReactNode {
  const [isForgotten, setForgotten] = useState(false);

  return (
    <LiveProvider onRefused={() => {}}>
      <BackupNotice />
      <button
        onClick={() => {
          setForgotten(true);
        }}
        type="button"
      >
        Forget
      </button>
      {isForgotten ? <ForgetBackupLine /> : null}
    </LiveProvider>
  );
}
