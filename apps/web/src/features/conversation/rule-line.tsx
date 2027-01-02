import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';

export interface RuleLineProps {
  // names the line, such as: fresh start
  readonly label: string;

  // the ID that a link scrolls to
  readonly anchor?: string;
  readonly children: ReactNode;
}

const line = css({
  _after: { borderTopWidth: '1px', content: '""', flex: '1' },
  _before: { borderTopWidth: '1px', content: '""', flex: '1' },
  alignItems: 'center',
  color: 'text.muted',
  display: 'flex',
  textStyle: 'note',
  gap: '2',
  paddingBlock: '1',
});

// A few words drawn across the list, where something changed for every turn below.
export function RuleLine(props: RuleLineProps): ReactNode {
  return (
    <li id={props.anchor}>
      <p aria-label={props.label} className={line} role="note">
        <span>{props.children}</span>
      </p>
    </li>
  );
}
