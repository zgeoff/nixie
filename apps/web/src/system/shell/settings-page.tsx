import { Page, PageHeader } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import type { SettingsPage as ShownPage } from './collect-settings-pages.ts';

const panel = css({
  minWidth: '0',
  scrollMarginBlockStart: '6',
  paddingBlock: '5',
  '&:empty': { display: 'none' },

  // a setting draws the line under itself, which the line between two panels replaces
  '& > :last-child': { borderBottomWidth: '0' },
  '&:not(:empty) ~ &:not(:empty)': { borderTopWidth: '1px', borderColor: 'border.hairline' },
});

export function SettingsPage(props: ShownPage): ReactNode {
  return (
    <Page width="narrow">
      <PageHeader title={props.page.label} />
      <div>
        {props.panels.map((entry) => (
          <div className={panel} key={entry.words} id={entry.from?.slice(1)}>
            <entry.Content />
          </div>
        ))}
      </div>
    </Page>
  );
}
