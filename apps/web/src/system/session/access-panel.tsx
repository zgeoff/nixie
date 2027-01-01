import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { SlippedCard } from '../design/slipped-card/slipped-card.tsx';
import { Wordmark } from '../design/wordmark/wordmark.tsx';
import { pageStyles } from '../shell/page-styles.ts';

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
      <div className={pageStyles.rowHeader}>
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
            '& input': { backgroundColor: 'canvas' },
          })}
        >
          <h1 className={pageStyles.subheading}>{props.heading}</h1>
          {props.children}
        </div>
      </SlippedCard>
      {props.below}
    </div>
  );
}
