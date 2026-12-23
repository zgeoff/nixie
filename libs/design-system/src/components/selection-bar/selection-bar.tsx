import { css } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { SlippedCard } from '../slipped-card/slipped-card.tsx';

const barStyles = css({
  _phone: {
    alignItems: 'stretch',
    flexDirection: 'column',
    gap: '12',
    paddingBlock: '14',
    paddingInline: '[15px]',
  },
  alignItems: 'center',
  display: 'flex',
  gap: '[26px]',
  justifyContent: 'space-between',
  paddingBlock: '[19px]',
  paddingInline: '[19px]',
});

const titleStyles = css({ textStyle: 'panelTitle' });
const noteStyles = css({ color: 'text.muted', marginTop: '2', textStyle: 'listDetail' });

const actionsStyles = css({
  _phone: { gap: '20', justifyContent: 'space-between' },
  alignItems: 'center',
  display: 'flex',
  flexShrink: 0,
  gap: '[26px]',
});

export interface SelectionBarProps extends Omit<
  ComponentProps<'section'>,
  'aria-label' | 'className' | 'style' | 'title'
> {
  readonly note?: string;
  readonly title: string;
}

// A bar that floats over a list, such as while the user has picked some of it. It says what it is
// about, and its children are what the user can do.
export function SelectionBar(props: SelectionBarProps) {
  const { children, note, title, ...sectionProps } = props;

  return (
    <section {...sectionProps} aria-label={title}>
      <SlippedCard variant="panel">
        <div className={barStyles}>
          <div role="status">
            <p className={titleStyles}>{title}</p>
            {note !== undefined && <p className={noteStyles}>{note}</p>}
          </div>
          <div className={actionsStyles}>{children}</div>
        </div>
      </SlippedCard>
    </section>
  );
}
