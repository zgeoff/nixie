import { Inline, Page, PageHeader, Pressable } from '@heynixie/design-system';
import { useQueryClient } from '@tanstack/react-query';
import type { ErrorComponentProps } from '@tanstack/react-router';
import { useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { PressLink } from '../links/press-link.ts';

// Stands in for a page that threw while it drew. The bar and the notices above it keep working.
export function BrokenPage(props: ErrorComponentProps): ReactNode {
  const isHome = useRouterState({ select: (state) => state.location.pathname === '/' });
  const queryClient = useQueryClient();

  // The answer that broke the page can still be in the cache, so the page would break on it again.
  const openAgain = (): void => {
    void queryClient.resetQueries();
    props.reset();
  };

  return (
    <Page>
      <div role="alert">
        <PageHeader title="This page stopped working" />
      </div>
      <p>Try opening it again or go to another page.</p>
      <Inline>
        <Pressable onClick={openAgain} kind="sky" size="medium" label="Open it again" />
        <PressLink
          arrow
          kind="plain"
          label={isHome ? 'Go to Activity' : 'Go to the first page'}
          size="medium"
          to={isHome ? '/activity' : '/'}
        />
      </Inline>
    </Page>
  );
}
