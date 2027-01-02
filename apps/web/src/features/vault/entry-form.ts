import { css } from '@heynixie/design-system/css';

export const entryForm = css({
  display: 'grid',
  gridTemplateColumns: { base: 'minmax(0,1fr)', lg: 'repeat(2,minmax(0,1fr))' },
  gap: '15px',
  alignItems: 'start',
  '& > label:has(input[type=checkbox])': { alignSelf: 'center', minHeight: '44px' },
  '& > :not(label, [data-field])': { gridColumn: '1 / -1' },
  '& input:not([type=checkbox]), & select': { backgroundColor: 'canvas', minWidth: '0' },
});
