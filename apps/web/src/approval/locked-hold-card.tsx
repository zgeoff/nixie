import type { ReactNode } from 'react';
import { useState } from 'react';
import type { LockCopyFailure } from '../lock/lock-copy-error';
import { LockSetupNotice } from '../lock/lock-setup-notice';
import { css } from '../styled-system/css';
import type { LockedHoldItem } from '../types';
import type { LockedHoldResult } from './use-locked-hold-answer';
import { useLockedHoldAnswer } from './use-locked-hold-answer';

export interface LockedHoldCardProps {
  readonly item: LockedHoldItem;

  // asks the parent to read the list again, after an answer
  readonly onRefresh: () => void;
}

const frame = css({
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderStyle: 'solid',
  borderWidth: '4px',
  marginBlock: '2',
  padding: '3',
});

// An approved action that waits for a fresh tap, because it reads a secret that only a tap opens and
// none is held. The control taps the passkey and lets the action run.
export function LockedHoldCard(props: LockedHoldCardProps): ReactNode {
  const action = props.item.action;
  const [message, setMessage] = useState<string | null>(null);
  const [lockCopy, setLockCopy] = useState<LockCopyFailure | null>(null);

  const answerer = useLockedHoldAnswer({
    actionID: action.actionID,
    onResult: (result: LockedHoldResult) => {
      const failure =
        result.status === 'passkey_failed'
          ? 'The passkey check did not finish. Nothing changed.'
          : null;

      const copyFailure =
        result.status === 'lock_copy'
          ? { reason: result.reason, credentialID: result.credentialID }
          : null;

      setMessage(failure);
      setLockCopy(copyFailure);

      if (result.status !== 'passkey_failed' && result.status !== 'lock_copy') {
        props.onRefresh();
      }
    },
  });

  return (
    <li aria-label={`Waiting for a tap ${action.tool}`} className={frame}>
      <p>
        <strong>Waiting for your tap.</strong> {action.sentence}
      </p>
      <ul aria-label="Fields">
        {Object.entries(action.fields).map(([name, value]) => (
          <li key={name}>
            {name}: {value}
          </li>
        ))}
      </ul>
      <button
        disabled={answerer.isPending}
        name="locked-hold-resume"
        onClick={() => {
          answerer.send();
        }}
        type="button"
      >
        Tap and resume
      </button>
      {message === null ? null : <p role="alert">{message}</p>}
      {lockCopy === null ? null : (
        <LockSetupNotice credentialID={lockCopy.credentialID} reason={lockCopy.reason} />
      )}
    </li>
  );
}
