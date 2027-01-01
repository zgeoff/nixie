import type { ErrorComponentProps } from '@tanstack/react-router';
import { Link, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../design/pressable/pressable.tsx';
import { pageStyles } from './page-styles.ts';

// Stands in for a page that threw while it drew. The bar and the notices above it keep working.
export function BrokenPage(props: ErrorComponentProps): ReactNode {
  const isHome = useRouterState({ select: (state) => state.location.pathname === '/' });

  return (
    <main className={pageStyles.page}>
      <div role="alert">
        <h1 className={pageStyles.heading}>This page stopped working</h1>
      </div>
      <p>Try opening it again or go to another page.</p>
      <div className={css({ display: 'flex', gap: '4', flexWrap: 'wrap', alignItems: 'center' })}>
        <Pressable onClick={props.reset} kind="sky" size="medium" label="Open it again" />
        <Link className={pageStyles.sectionLink} to={isHome ? '/activity' : '/'}>
          {isHome ? 'Go to Activity' : 'Go to the first page'}
        </Link>
      </div>
    </main>
  );
}
