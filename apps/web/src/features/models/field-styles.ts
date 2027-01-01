import { css } from '../../styled-system/css';

// The look of a single field on the models page.
export const fieldStyles = {
  group: css({ display: 'flex', flexDirection: 'column', minWidth: '0', gap: '1.5' }),
  field: css({
    minWidth: '0',
    maxWidth: 'full',
    minHeight: '11',
    textOverflow: 'ellipsis',
  }),
  label: css({
    alignItems: 'flex-start',
    display: 'flex',
    flexDirection: 'column',
    fontSize: 'sm',
    gap: '1.5',
    minWidth: '0',
  }),
};
