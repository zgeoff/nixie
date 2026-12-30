import { css } from '../../styled-system/css';

// The look of a single field on the models page.
export const fieldStyles = {
  group: css({ display: 'flex', flexDirection: 'column', gap: '1' }),
  field: css({
    backgroundColor: 'surface',
    borderColor: 'borderStrong',
    borderWidth: '1px',
    maxWidth: 'full',
    minHeight: { base: '9', _touch: '11' },
    padding: '1',
  }),
  label: css({
    alignItems: 'flex-start',
    display: 'flex',
    flexDirection: 'column',
    fontSize: 'sm',
    gap: '1',
  }),
};
