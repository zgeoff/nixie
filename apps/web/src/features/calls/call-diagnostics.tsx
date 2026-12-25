import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CallLog } from './session/create-call-log.ts';

export interface CallDiagnosticsProps {
  readonly log: CallLog;
  readonly isLive: boolean;
}

export function CallDiagnostics(props: CallDiagnosticsProps): ReactNode {
  return (
    <details>
      <summary>Call diagnostics</summary>
      <div className={pageStyles.stack}>
        <p className={pageStyles.muted}>
          The log holds times and volume levels. It holds no sound and no words.
        </p>
        <div className={pageStyles.actions}>
          {props.isLive ? (
            <button className={pageStyles.button} onClick={props.log.mark} type="button">
              Mark interruption
            </button>
          ) : null}
          <button className={pageStyles.button} onClick={props.log.write} type="button">
            Save call log
          </button>
        </div>
      </div>
    </details>
  );
}
