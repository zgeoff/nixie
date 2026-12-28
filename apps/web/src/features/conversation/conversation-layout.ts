import { css } from '../../styled-system/css';

// Fills the window below the notices. A card that pops up stands at the end of a wide window, so the page
// ends before it, and the card covers neither the message box nor Send.
export const conversationLayout = css({
  display: 'flex',
  flexDirection: 'column',
  inset: '0',
  position: 'absolute',
  md: {
    'body:has([data-question-popup]) &': {
      paddingInlineEnd: 'calc(token(sizes.md) + token(spacing.4))',
    },
  },
});
