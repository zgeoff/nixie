import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CallLog } from './session/create-call-log.ts';

export interface CallDiagnosticsProps {
  readonly log: CallLog;
  readonly isLive: boolean;
}

export function CallDiagnostics(props: CallDiagnosticsProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const [markers, setMarkers] = useState(props.log.readMarkCount);

  return (
    <>
      <Pressable
        kind={isOpen ? 'sky' : 'plain'}
        size="small"
        label="Call diagnostics"
        aria-expanded={isOpen}
        onClick={() => {
          setOpen(!isOpen);
        }}
      />
      {isOpen ? (
        <div className={css({ flexBasis: 'full', display: 'grid', gap: '2', minWidth: '0' })}>
          <div className={pageStyles.actions}>
            {props.isLive ? (
              <Pressable
                size="small"
                kind="plain"
                label="Mark interruption"
                onClick={() => {
                  props.log.mark();

                  setMarkers(props.log.readMarkCount());
                }}
              />
            ) : null}
            <Pressable
              size="small"
              kind="plain"
              label="Save call log"
              icon="download"
              onClick={props.log.write}
            />
            {markers === 0 ? null : (
              <p role="status">
                {markers === 1
                  ? '1 interruption marked'
                  : `${String(markers)} interruptions marked`}
              </p>
            )}
          </div>
          <p className={pageStyles.muted}>
            Save timing and volume levels without audio or transcripts.
          </p>
        </div>
      ) : null}
    </>
  );
}
