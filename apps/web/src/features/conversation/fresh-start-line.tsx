import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { ShownTime } from '../../system/shell/shown-time.tsx';

export interface FreshStartLineProps {
  readonly atMs: number;
}

const line = css({
  _after: { borderTopWidth: '1px', content: '""', flex: '1' },
  _before: { borderTopWidth: '1px', content: '""', flex: '1' },
  alignItems: 'center',
  color: 'textMuted',
  display: 'flex',
  fontSize: 'xs',
  gap: '2',
  paddingBlock: '1',
});

// Where the user started the conversation fresh, drawn across the list. The assistant's turns below
// it know nothing of the messages above.
export function FreshStartLine(props: FreshStartLineProps): ReactNode {
  return (
    <li>
      <p aria-label="fresh start" className={line} role="note">
        <span>
          Started fresh at <ShownTime atMs={props.atMs} />
        </span>
      </p>
    </li>
  );
}
