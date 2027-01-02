import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { formatProbeResult } from './format-probe-result.ts';
import type { Question } from './types.ts';

interface SendChecksProps {
  readonly reason: Question['reason'];
}

const list = css({ color: 'text.muted', textStyle: 'note' });

// Each time that nixie checked whether a send happened, and what it found.
export function SendChecks(props: SendChecksProps): ReactNode {
  if (props.reason.kind !== 'unknown-send' || props.reason.probes.length === 0) {
    return null;
  }

  return (
    <ul aria-label="Checks" className={list}>
      {props.reason.probes.map((probe, index) => (
        <li key={index}>
          nixie checked at{' '}
          <time dateTime={new Date(probe.atMs).toISOString()}>
            {new Date(probe.atMs).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </time>
          : {formatProbeResult(probe.found)}.
        </li>
      ))}
    </ul>
  );
}
