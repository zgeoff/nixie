import { css } from '@heynixie/styled-system';
import type { ComponentProps, ReactNode } from 'react';

const rowStyles = css({
  _phone: { gap: '8' },
  alignItems: 'baseline',
  display: 'flex',
  gap: '10',
});

const titleStyles = css({
  _phone: { textStyle: 'listTitlePhone' },
  minWidth: '[0]',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  textStyle: 'listTitle',
  whiteSpace: 'nowrap',
});

const detailStyles = css({
  _phone: { textStyle: 'listDetail' },
  color: 'text.muted',
  flexShrink: 0,
  textStyle: 'menuItem',
});

const actionsStyles = css({
  color: 'text.muted',
  display: 'flex',
  flexShrink: 0,
  gap: '20',
  marginLeft: 'auto',
  textStyle: 'listDetail',
});

export interface ListHeadingProps extends Omit<
  ComponentProps<'h2'>,
  'className' | 'style' | 'title'
> {
  readonly detail?: ReactNode;
  readonly title: string;
}

// The name of a list, how many it holds, and at the far end what to do with it. The rest of its props
// go to the heading.
export function ListHeading(props: ListHeadingProps) {
  const { children, detail, title, ...headingProps } = props;

  return (
    <div className={rowStyles}>
      <h2 {...headingProps} className={titleStyles}>
        {title}
      </h2>
      {detail !== undefined && <p className={detailStyles}>{detail}</p>}
      {children !== undefined && <div className={actionsStyles}>{children}</div>}
    </div>
  );
}
