import type { ReactNode } from 'react';
import { Page, PageHeader, Stack } from '../../src/index.ts';

export default function PageSection(): ReactNode {
  return (
    <Stack>
      <Page>
        <PageHeader title="A wide page" />
        <p>Lists and most other pages.</p>
      </Page>
      <Page width="narrow">
        <PageHeader title="A narrow page" />
        <p>A few settings or a short form, which read better in a short line.</p>
      </Page>
      <Page width="split">
        <PageHeader title="A split page" />
        <p>One thing with its details beside it on a large window.</p>
      </Page>
    </Stack>
  );
}
