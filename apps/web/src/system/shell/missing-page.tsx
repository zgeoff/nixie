import { Page, PageHeader } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { PressLink } from '../links/press-link.ts';

// What an address shows that no page answers: a mistyped one, or one of a feature that this session
// can't use.
export function MissingPage(): ReactNode {
  return (
    <Page>
      <PageHeader title="Page not found" />
      <p>
        This browser has no page at this address. Check the link. This installation may not include
        the feature, or this browser may not have access to it.
      </p>
      <div>
        <PressLink arrow kind="plain" label="Go to the first page" size="medium" to="/" />
      </div>
    </Page>
  );
}
