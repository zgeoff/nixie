import type { ErrorComponentProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';

const page = css({ marginInline: 'auto', maxWidth: '3xl', padding: '4' });

// Stands in for a page that threw while it drew. The bar and the notices above it keep working.
export function BrokenPage(props: ErrorComponentProps): ReactNode {
  return (
    <main className={page}>
      <p role="alert">
        This page stopped working, and the others still work.{' '}
        <button onClick={props.reset} type="button">
          Open it again
        </button>
      </p>
    </main>
  );
}
