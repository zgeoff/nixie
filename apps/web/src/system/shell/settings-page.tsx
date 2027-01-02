import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import type { SettingsPage as Page } from './collect-settings-pages.ts';
import { pageStyles } from './page-styles.ts';

const settings = css({
  display: 'grid',
  gap: '1',
  maxWidth: '40rem',
  width: 'full',
  marginInline: 'auto',
});

const panel = css({
  minWidth: '0',
  scrollMarginBlockStart: '6',
  paddingBlock: '5',
  '&:empty': { display: 'none' },
  '&:not(:empty) ~ &:not(:empty)': { borderTopWidth: '1px', borderColor: 'border.hairline' },
});

export function SettingsPage(props: Page): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div className={settings}>
        <h1 className={pageStyles.heading}>{props.page.label}</h1>
        {props.panels.map((entry) => (
          <div className={panel} key={entry.words} id={entry.from?.slice(1)}>
            <entry.Content />
          </div>
        ))}
      </div>
    </main>
  );
}
