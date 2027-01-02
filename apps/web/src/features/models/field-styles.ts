import { css } from '@heynixie/design-system/css';

export const fieldStyles = {
  pair: css({
    display: 'grid',
    gap: '3',
    gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 14rem),1fr))',
  }),
  rates: css({
    display: 'grid',
    alignItems: 'end',
    gap: '3',
    gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 8rem),1fr))',
  }),
};
