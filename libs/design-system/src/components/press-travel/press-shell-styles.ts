import { css } from '@heynixie/styled-system';

// the shell of a pressable, which reads how far it has risen or been pressed from the button round it
export const pressShellStyles = css({
  _calm: { translate: '[none]' },
  borderColor: 'border.press',
  borderRadius: 'round',
  borderStyle: 'solid',
  borderWidth: 'press',
  boxShadow: '[0 0 0 0.5px {colors.border.press}]',
  display: 'flex',
  flex: '[1]',
  flexDirection: 'column',
  height: '[calc(100% - var(--press))]',
  marginTop: '[var(--press)]',
  overflow: 'hidden',
  position: 'relative',
  transitionDuration: '[var(--travel)]',
  transitionProperty: '[height, margin-top, translate]',
  transitionTimingFunction: '[var(--travel-easing)]',
  translate: '[0 var(--lift)]',
});
