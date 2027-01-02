import type { ComponentProps } from 'react';
import { css } from '../../../styled-system/css';
import { Pressable } from '../pressable/pressable.tsx';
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

const heading = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '2',
});

const titleStyles = css({
  display: 'flex',
  gap: '3',
  alignItems: 'center',
  textStyle: 'menuPlace',
  _before: {
    content: "''",
    width: '16px',
    height: '16px',
    borderRadius: '5px',
    borderColor: 'border.block',
    borderWidth: 'thin',
    backgroundColor: 'bright.sky',
    boxShadow: '3px 3px 0 {colors.bright.pink}',
    transform: 'rotate(-6deg)',
  },
});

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
  readonly onClear?: (() => void) | undefined;
  readonly clearLabel?: string;
  readonly busy?: boolean;
}

// A bar that floats over a list, such as while the user has picked some of it. It says what it is
// about, and its children are what the user can do.
export function SelectionBar(props: SelectionBarProps) {
  const { children, title, onClear, clearLabel, busy, ...sectionProps } = props;

  return (
    <section {...sectionProps} aria-label={title} aria-busy={busy}>
      <SlippedCard variant="panel">
        <div className={barStyles}>
          <div className={heading}>
            <p role="status" className={titleStyles}>
              {title}
            </p>
            {onClear === undefined ? null : (
              <Pressable
                label={clearLabel ?? 'Clear'}
                kind="plain"
                size="small"
                icon="close"
                type="button"
                disabled={busy === true}
                onClick={onClear}
              />
            )}
          </div>
          <div className={actionsStyles}>{children}</div>
        </div>
      </SlippedCard>
    </section>
  );
}
