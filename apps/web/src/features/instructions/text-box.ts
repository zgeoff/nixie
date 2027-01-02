import { css } from '@heynixie/design-system/css';

export const textBox = css({
  backgroundColor: 'bg.card',
  borderColor: 'border.hairline',
  borderRadius: 'panelField',
  borderWidth: '1px',
  minWidth: '0',
  lineHeight: '1.6',
  overflowWrap: 'anywhere',
  scrollbarWidth: 'thin',
  fontFamily: 'mono',
  fontSize: 'sm',
  maxHeight: 'min(45dvh, 24rem)',
  maxWidth: 'full',
  overflowY: 'auto',
  padding: { base: '12px', md: '16px' },
  whiteSpace: 'pre-wrap',
});
