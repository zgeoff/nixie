import type { ComponentProps } from 'react';
import { css } from '../../../styled-system/css';
import { SlippedCard } from '../slipped-card/slipped-card.tsx';

const insideStyles = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '16px',
  minWidth: '0',
  '& textarea, & input:not([type=checkbox])': { backgroundColor: 'canvas' },

  _phone: { paddingBottom: '9px', paddingInline: '11px', paddingTop: '11px' },
  paddingBottom: '22px',
  paddingInline: '19px',
  paddingTop: '19px',
});

export function MemoryCard(props: ComponentProps<'section'>) {
  const { children, ...section } = props;

  return (
    <section
      {...section}
      className={css({ scrollMarginTop: '12px', paddingRight: 'slipX', paddingBottom: 'slipY' })}
    >
      <SlippedCard variant="panel">
        <div className={insideStyles}>{children}</div>
      </SlippedCard>
    </section>
  );
}
