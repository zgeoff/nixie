import type { ComponentProps, ReactNode } from 'react';
import { cva } from '../styled-system/css';

const pageStyles = cva({
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4',
    marginInline: 'auto',
    minWidth: '0',
    overflowWrap: 'anywhere',
    padding: { base: '4', md: '6' },
    width: 'full',
  },
  variants: {
    width: {
      narrow: { maxWidth: '2xl' },
      wide: { maxWidth: '4xl' },

      // one thing with its details beside it, which only a large window has room for
      split: { maxWidth: { base: '4xl', lg: '76rem' } },
    },
  },
});

interface PageProps extends Omit<ComponentProps<'main'>, 'className' | 'style'> {
  readonly width?: 'wide' | 'narrow' | 'split';
}

export function Page(props: PageProps): ReactNode {
  const { width = 'wide', ...mainProps } = props;

  return <main {...mainProps} className={pageStyles({ width })} />;
}
