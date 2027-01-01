import type { ComponentProps } from 'react';
import { css } from '../../../styled-system/css';
import { SlippedCard } from '../slipped-card/slipped-card.tsx';

const barStyles = css({
  _phone: {
    alignItems: 'stretch',
    flexDirection: 'column',
    gap: '12px',
    paddingBlock: '14px',
    paddingInline: '15px',
  },
  alignItems: 'stretch',
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  justifyContent: 'space-between',
  paddingBlock: '19px',
  paddingInline: '19px',
});

const titleStyles = css({ textStyle: 'panelTitle' });

const actionsStyles = css({
  _phone: { gap: '20px', justifyContent: 'space-between' },
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  minWidth: '0',
  gap: '26px',
});

export interface SelectionBarProps extends Omit<
  ComponentProps<'section'>,
  'aria-label' | 'className' | 'style' | 'title'
> {
  readonly title: string;
}

// A bar that floats over a list, such as while the user has picked some of it. It says what it is
// about, and its children are what the user can do.
export function SelectionBar(props: SelectionBarProps) {
  const { children, title, ...sectionProps } = props;

  return (
    <section {...sectionProps} aria-label={title}>
      <SlippedCard variant="panel">
        <div className={barStyles}>
          <div role="status">
            <p className={titleStyles}>{title}</p>
          </div>
          <div className={actionsStyles}>{children}</div>
        </div>
      </SlippedCard>
    </section>
  );
}
