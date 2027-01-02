import { SlippedCard } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { BackLink } from '../../../system/links/back-link.tsx';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ThreadSettings } from '../settings/thread-settings.tsx';

export function ThreadSettingsPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <div
        className={css({
          maxWidth: '40rem',
          width: 'full',
          marginInline: 'auto',
          display: 'grid',
          gap: '4',
        })}
      >
        <header className={pageStyles.rowHeader}>
          <h1 className={pageStyles.heading}>Thread settings</h1>
          <BackLink to="/threads" label="Back to threads" />
        </header>
        <div className={css({ paddingInlineEnd: 'slipX', paddingBottom: 'slipY' })}>
          <SlippedCard variant="card">
            <div className={css({ padding: { base: '5', md: '7' } })}>
              <ThreadSettings />
            </div>
          </SlippedCard>
        </div>
      </div>
    </main>
  );
}
