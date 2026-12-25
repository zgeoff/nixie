import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { formatTurnEnd } from './format-turn-end.ts';
import { TurnTools } from './turn-tools.tsx';
import type { EndedTurn } from './types.ts';

export interface TurnSummaryProps {
  readonly turn: EndedTurn;
}

const item = css({ color: 'textMuted', fontSize: 'sm', overflowWrap: 'anywhere' });

const opener = css({
  cursor: 'pointer',
  _before: { content: '"▸ "' },
  _expanded: { _before: { content: '"▾ "' } },
});

// What a turn that ended on this page did: the tools it used and how each ended. The Activity page
// keeps the lasting record.
export function TurnSummary(props: TurnSummaryProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const end = formatTurnEnd(props.turn);
  const calls = props.turn.calls;

  if (end === null && calls.length === 0) {
    return null;
  }

  return (
    <li className={item}>
      {calls.length === 0 ? null : (
        <button
          aria-expanded={isOpen}
          className={opener}
          onClick={() => {
            setOpen(!isOpen);
          }}
          type="button"
        >
          {calls.length === 1 ? 'Used 1 tool' : `Used ${calls.length} tools`}
        </button>
      )}
      {isOpen ? <TurnTools turn={props.turn} /> : null}
      {end === null ? null : <p role="status">{end}</p>}
    </li>
  );
}
