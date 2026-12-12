import type { ReactNode } from 'react';
import { css } from '../styled-system/css';

export interface ViewToggleProps {
  readonly isOpen: boolean;

  readonly onToggle: () => void;
}

export const viewButton = css({ color: 'link', cursor: 'pointer', textDecoration: 'underline' });

// The View button of a notice, which opens and closes what the notice changed.
export function ViewToggle(props: ViewToggleProps): ReactNode {
  return (
    <button
      aria-expanded={props.isOpen}
      className={viewButton}
      onClick={props.onToggle}
      type="button"
    >
      View
    </button>
  );
}
