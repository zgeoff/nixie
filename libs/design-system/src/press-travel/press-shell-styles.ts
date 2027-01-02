import { css } from '../styled-system/css';

// the shell of a pressable, which reads how far it has risen or been pressed from the button round it
export const pressShellStyles = css({
  _calm: { translate: 'none' },
  borderColor: 'var(--press-line, {colors.border.press})',
  borderStyle: 'solid',
  borderWidth: 'press',
  boxShadow: '0 0 0 0.5px var(--press-line, {colors.border.press})',
  display: 'flex',
  flex: '1',
  flexDirection: 'column',
  height: 'calc(100% - var(--press))',
  marginTop: 'var(--press)',
  overflow: 'hidden',
  position: 'relative',
  transitionDuration: 'var(--travel)',
  transitionProperty: 'height, margin-top, translate',
  transitionTimingFunction: 'var(--travel-easing)',
  translate: '0 var(--lift)',
});
