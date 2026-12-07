import type { ReactNode } from 'react';
import { css } from '../styled-system/css';

export interface RecoveryCodeNoticeProps {
  // the recovery code as text, in groups of 4
  readonly code: string;

  // what made the code, in a sentence
  readonly reason: string;

  // drops the code from the page
  readonly onDone: () => void;
}

const frame = css({
  borderWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  padding: '3',
});

const shown = css({ fontFamily: 'mono', fontWeight: 'bold', userSelect: 'all' });

// Shows a recovery code once. The code sits in the state of the component that renders this notice
// and nowhere else, so it is gone when you say you saved it, and when the page reloads.
export function RecoveryCodeNotice(props: RecoveryCodeNoticeProps): ReactNode {
  return (
    <div className={frame} role="status">
      <p>{props.reason}</p>
      <output aria-label="Recovery code" className={shown}>
        {props.code}
      </output>
      <p>
        Write this recovery code down now, and keep it outside your passkey manager. nixie shows it
        only this once and keeps no copy. When no passkey that opens locked entries is at hand, the
        code sets another passkey up to open them.
      </p>
      <div>
        <button onClick={props.onDone} type="button">
          I saved the recovery code
        </button>
      </div>
    </div>
  );
}
