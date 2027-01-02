import { PageHeader, SlippedCard, Wordmark } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';

interface AccessPanelProps {
  readonly heading: string;
  readonly besideWordmark?: ReactNode;
  readonly children: ReactNode;
  readonly below?: ReactNode;
}

// The browser can show these pages before it knows who has signed in.
export function AccessPanel(props: AccessPanelProps): ReactNode {
  return (
    <div
      className={css({
        marginInline: 'auto',
        maxWidth: '30rem',
        paddingInline: '5',
        paddingBlock: { base: '5', md: 'clamp(1rem, 8dvh, 6rem)' },
        display: 'flex',
        flexDirection: 'column',
        gap: '6',
        overflowWrap: 'anywhere',
      })}
    >
      <div
        className={css({
          alignItems: 'center',
          display: 'flex',
          gap: '4',
          justifyContent: 'space-between',
        })}
      >
        <Wordmark size="small" />
        {props.besideWordmark}
      </div>
      <SlippedCard variant="panel">
        <div
          className={css({
            display: 'flex',
            flexDirection: 'column',
            gap: '4',
            padding: { base: '4', md: '6' },
          })}
        >
          <PageHeader title={props.heading} />
          {props.children}
        </div>
      </SlippedCard>
      {props.below}
    </div>
  );
}
