import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from './page-styles.ts';

// What an address shows that no page answers: a mistyped one, or one of a feature that this session
// can't use.
export function MissingPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Page not found</h1>
      <p className={css({ maxWidth: '50ch' })}>
        This browser has no page at this address. Check the link. This installation may not include
        the feature, or this browser may not have access to it.
      </p>
      <div>
        <Link className={pageStyles.sectionLink} to="/">
          Go to the first page
        </Link>
      </div>
    </main>
  );
}
