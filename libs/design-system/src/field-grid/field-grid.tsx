import type { ReactNode } from 'react';
import { css } from '../styled-system/css';

interface FieldGridProps {
  readonly children: ReactNode;
}

const grid = css({
  alignItems: 'start',
  display: 'grid',
  gap: '4',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 14rem), 1fr))',
  minWidth: '0',
});

// Lays fields side by side, and one under another when they don't fit.
export function FieldGrid(props: FieldGridProps): ReactNode {
  return <div className={grid}>{props.children}</div>;
}
