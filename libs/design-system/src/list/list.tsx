import type { ComponentProps, ReactNode } from 'react';
import { cva } from '../styled-system/css';

// The list sets how tall its rows are, and each row draws the line under itself.
const listStyles = cva({
  base: {
    display: 'flex',
    flexDirection: 'column',
    listStyleType: 'none',
    minWidth: '0',
  },
  variants: {
    density: {
      compact: { '--row-line': '28px', '--row-padding': '{spacing.2}', '--row-title': '16px' },
      normal: { '--row-line': '24px', '--row-padding': '{spacing.4}', '--row-title': '18px' },
    },
  },
});

interface ListProps extends Omit<ComponentProps<'ul'>, 'className' | 'style'> {
  readonly density?: 'normal' | 'compact';
}

export function List(props: ListProps): ReactNode {
  const { density = 'normal', ...listProps } = props;

  return <ul {...listProps} className={listStyles({ density })} />;
}
