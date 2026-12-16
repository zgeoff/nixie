import type { ReactNode } from 'react';
import type { EndedTurn } from '../conversation/apply-live-event.ts';
import { formatCall, formatTurnEnd } from '../conversation/format-turn-activity.ts';
import { css } from '../styled-system/css';

export interface TurnSummaryProps {
  readonly turn: EndedTurn;
}

const item = css({ color: 'textMuted', fontSize: 'sm', overflowWrap: 'anywhere' });

// What a turn that ended on this page did: the tools it used and how each ended. The Activity page
// keeps the lasting record.
export function TurnSummary(props: TurnSummaryProps): ReactNode {
  const end = formatTurnEnd(props.turn);
  const calls = props.turn.calls;

  if (end === null && calls.length === 0) {
    return null;
  }

  return (
    <li className={item}>
      {calls.length === 0 ? null : (
        <details>
          <summary className={css({ cursor: 'pointer' })}>
            {calls.length === 1 ? 'Used 1 tool' : `Used ${calls.length} tools`}
          </summary>
          <ul className={css({ paddingBlock: '1', paddingInlineStart: '4' })}>
            {calls.map((call, index) => (
              <li key={index}>{formatCall(call)}</li>
            ))}
          </ul>
        </details>
      )}
      {end === null ? null : <p role="status">{end}</p>}
    </li>
  );
}
