import type { ComponentProps, ReactNode } from 'react';
import { css, cva } from '../styled-system/css';
import { isDrawn } from '../utils/is-drawn.ts';

const rowStyles = css({
  alignItems: 'center',
  columnGap: '4',
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  minWidth: '0',
  rowGap: '2',
});

const wordsStyles = css({
  alignItems: 'baseline',
  columnGap: { base: '8px', sm: '10px' },
  display: 'flex',
  flexWrap: 'wrap',
  minWidth: '0',
});

const titleStyles = cva({
  base: { lineHeight: '1.25', minWidth: '0', overflowWrap: 'anywhere' },
  variants: {
    size: {
      section: { _phone: { textStyle: 'listTitlePhone' }, textStyle: 'listTitle' },
      group: { textStyle: 'panelTitle' },
      label: { color: 'text.muted', textStyle: 'menuGroup' },
    },
  },
});

const detailStyles = cva({
  base: { color: 'text.muted', minWidth: '0', overflowWrap: 'anywhere' },
  variants: {
    size: {
      section: { _phone: { textStyle: 'listDetail' }, textStyle: 'menuItem' },
      group: { textStyle: 'listDetail' },
      label: { textStyle: 'note' },
    },
  },
});

const actionsStyles = css({
  alignItems: 'center',
  color: 'text.muted',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  maxWidth: 'full',
  textStyle: 'listDetail',
});

export interface ListHeadingProps extends Omit<
  ComponentProps<'h2'>,
  'children' | 'className' | 'style' | 'title'
> {
  readonly title: string;
  readonly level?: 2 | 3 | 4;
  readonly size?: 'section' | 'group' | 'label';
  readonly detail?: ReactNode;
  readonly actions?: ReactNode;
}

// The name of a list, how many it holds or how it stands, and at the far end what to do with it. The
// rest of its props go to the heading.
export function ListHeading(props: ListHeadingProps): ReactNode {
  const { actions, detail, level = 2, size = 'section', title, ...headingProps } = props;
  const Heading = `h${level}` as const;

  return (
    <div className={rowStyles}>
      <div className={wordsStyles}>
        <Heading {...headingProps} className={titleStyles({ size })}>
          {title}
        </Heading>
        {isDrawn(detail) && <p className={detailStyles({ size })}>{detail}</p>}
      </div>
      {isDrawn(actions) && <div className={actionsStyles}>{actions}</div>}
    </div>
  );
}
