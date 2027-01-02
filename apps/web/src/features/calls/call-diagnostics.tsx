import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { Icon } from '../../system/design/icon/icon.tsx';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CallLog } from './session/create-call-log.ts';

export interface CallDiagnosticsProps {
  readonly log: CallLog;
  readonly isLive: boolean;
}

export function CallDiagnostics(props: CallDiagnosticsProps): ReactNode {
  const [markers, setMarkers] = useState(props.log.readMarkCount);

  const mark = () => {
    props.log.mark();

    setMarkers(props.log.readMarkCount());
  };

  return (
    <>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '2',
          marginInlineStart: 'auto',
          minHeight: '44px',
        })}
      >
        <TextAction
          size="note"
          title="Download timing and volume levels as JSON."
          onClick={props.log.write}
        >
          <span className={css({ display: 'flex', alignItems: 'center', gap: '1' })}>
            <Icon name="download" size="17" />
            Save call log
          </span>
        </TextAction>
        {props.isLive ? (
          <ActionMenu
            label="Call log actions"
            items={[{ label: 'Mark interruption', onSelect: mark }]}
          />
        ) : null}
      </div>
      {markers === 0 ? null : (
        <p className={pageStyles.muted} role="status">
          {markers === 1 ? '1 interruption marked' : `${String(markers)} interruptions marked`}
        </p>
      )}
    </>
  );
}
