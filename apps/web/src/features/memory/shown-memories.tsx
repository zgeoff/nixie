import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ShownMemoryListProps } from './shown-memory-list.tsx';
import { ShownMemoryList } from './shown-memory-list.tsx';

const quiet = css({ color: 'textMuted', fontSize: 'sm' });

// One line under a turn that says how many memories nixie had before it, and opens to their words as
// they were then, each with how well it matched.
export function ShownMemories(props: ShownMemoryListProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const count = props.versions.length;
  const label = `Had ${String(count)} ${count === 1 ? 'memory' : 'memories'} in view`;

  return (
    <li aria-label={label} className={quiet}>
      <span>{label}</span>
      {' · '}
      <button
        aria-expanded={isOpen}
        className={pageStyles.link}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {isOpen ? 'Hide memories' : 'View memories'}
      </button>
      {isOpen ? <ShownMemoryList {...props} /> : null}
    </li>
  );
}
