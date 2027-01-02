import { css } from '../../styled-system/css';

export const entryForm = css({
  display: 'grid',
  gridTemplateColumns: { base: 'minmax(0,1fr)', lg: 'repeat(2,minmax(0,1fr))' },
  gap: '15px',
  backgroundColor: 'bg.card',
  borderRadius: 'panel',
  borderWidth: 'press',
  borderColor: 'border.card',
  boxShadow: '4px 5px 0 {colors.bg.slip}',
  alignItems: 'start',
  '& > label:has(input[type=checkbox])': { alignSelf: 'center', minHeight: '44px' },
  padding: { base: '14px', md: '22px' },
  '& > :not(label, [data-field])': { gridColumn: '1 / -1' },
  '& input:not([type=checkbox]), & select': { backgroundColor: 'canvas', minWidth: '0' },
});
