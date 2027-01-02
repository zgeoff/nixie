import { css } from '../styled-system/css';

// Stacks a dialog's body on its footer. The body scrolls, except on a window too short to show both,
// where the two scroll together.
export const dialogColumnStyles = css({
  display: 'flex',
  flex: '1',
  flexDirection: 'column',
  minHeight: '0',
  minWidth: '0',
  '@media (max-height: 360px)': { overflowY: 'auto', '& > *': { flexShrink: 0 } },
});
