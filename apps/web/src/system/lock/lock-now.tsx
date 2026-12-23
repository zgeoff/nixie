import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useReadAct } from '../act/use-read-act.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { readLockWarnings } from './read-lock-warnings.ts';
import { useBrowserLock } from './use-browser-lock.ts';

export interface LockNowProps {
  readonly className: string;
}

// Locks this browser, and asks first when the lock would end something, such as a call.
export function LockNow(props: LockNowProps): ReactNode {
  const nixie = useNixieClient();
  const lock = useBrowserLock();
  const modules = useWebModules();
  const read = useReadAct();
  const [isReading, setReading] = useState(false);
  const [warnings, setWarnings] = useState<readonly string[]>([]);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (warnings.length > 0) {
      dialogRef.current?.showModal();
    }
  }, [warnings]);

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

  return (
    <>
      <button
        className={props.className}
        disabled={isReading}
        onClick={() => {
          void start();
        }}
        type="button"
      >
        Lock now
      </button>
      {warnings.length === 0 ? null : (
        <dialog
          aria-label="Lock this browser"
          className={pageStyles.dialog}
          onClose={() => {
            setWarnings([]);
          }}
          ref={dialogRef}
        >
          <div className={pageStyles.stack}>
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
            <div className={pageStyles.actions}>
              <button className={pageStyles.button} onClick={lock.press} type="button">
                Lock it anyway
              </button>
              <button
                className={pageStyles.button}
                onClick={() => {
                  dialogRef.current?.close();
                }}
                type="button"
              >
                Keep it open
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
