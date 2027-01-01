import { css } from '../../styled-system/css';

export const entryForm = css({
  display: 'grid',
  gridTemplateColumns: { base: 'minmax(0,1fr)', lg: 'repeat(2,minmax(0,1fr))' },
  gap: '15px',
  backgroundColor: 'bg.card',
  borderRadius: 'panel',
  borderWidth: 'thin',
  borderColor: 'border.slip',
  padding: { base: '14px', md: '22px' },
  '& > :not(label, [data-field])': { gridColumn: '1 / -1' },
  '& input:not([type=checkbox]), & select': { backgroundColor: 'canvas', minWidth: '0' },
});
