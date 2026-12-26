import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';

const page = css({ marginInline: 'auto', maxWidth: '3xl', padding: '4' });
const link = css({ color: 'link', textDecoration: 'underline' });

// What an address shows that no page answers: a mistyped one, or one of a feature that this session
// can't use.
export function MissingPage(): ReactNode {
  return (
    <main className={page}>
      <p>
        This browser has no page at this address. This nixie may not have the feature, or this
        browser may not be allowed to use it.{' '}
        <Link className={link} to="/">
          Go to the first page
        </Link>
      </p>
    </main>
  );
}
