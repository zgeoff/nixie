import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useReadAct } from '../act/use-read-act.ts';
import { ConfirmationDialog } from '../design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../design/pressable/pressable.tsx';
import { useWebModules } from '../modules/use-web-modules.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { readLockWarnings } from './read-lock-warnings.ts';
import { useBrowserLock } from './use-browser-lock.ts';

// Locks this browser, and asks first when the lock would end something, such as a call. Only a passkey
// opens the lock, so it shows only while the page knows of one.
export function LockNow(): ReactNode {
  const nixie = useNixieClient();
  const lock = useBrowserLock();
  const modules = useWebModules();
  const read = useReadAct();
  const passkeys = useQuery(buildOperationQuery(nixie, 'devices.list-passkeys', {}));
  const [isReading, setReading] = useState(false);
  const [warnings, setWarnings] = useState<readonly string[]>([]);

  const dismiss = (): void => {
    setWarnings([]);
  };

  const start = async (): Promise<void> => {
    setReading(true);

    const found = await readLockWarnings(nixie, modules, read);

    setReading(false);

    if (found.length === 0) {
      lock.press();
    } else {
      setWarnings(found);
    }
  };

  if (passkeys.data?.some((passkey) => passkey.endedAtMs === null) !== true) {
    return null;
  }

  return (
    <>
      <Pressable
        kind="plain"
        label="Lock now"
        size="small"
        disabled={isReading}
        onClick={() => {
          void start();
        }}
        type="button"
      />
      {warnings.length === 0 ? null : (
        <ConfirmationDialog heading="Lock this browser" onDismiss={dismiss}>
          {warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
          <div className={pageStyles.actions}>
            <Pressable
              data-dialog-focus=""
              kind="plain"
              label="Keep it open"
              onClick={dismiss}
              size="medium"
            />
            <Pressable kind="pink" label="Lock it anyway" onClick={lock.press} size="medium" />
          </div>
        </ConfirmationDialog>
      )}
    </>
  );
}
