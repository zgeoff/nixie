import { css } from '@heynixie/styled-system';

// How a pressable moves. The button keeps its box and owns the click and the ring, so nothing
// around it moves. Its shell reads these values: it rises on hover, and on press its top moves down
// while its bottom stays still.
export const pressTravelStyles = css({
  '--lift': '0px',
  '--press': '0px',
  '--travel': '{durations.settle}',
  '--travel-easing': '{easings.spring}',
  _active: { '--press': '4px', '--travel': '{durations.press}', '--travel-easing': 'ease-out' },
  _disabled: {
    _active: { '--press': '0px' },
    _hover: { '--lift': '0px' },
    cursor: 'not-allowed',
    opacity: '[0.45]',
  },
  _hoverable: { _hover: { '--lift': '-1px' } },
  alignItems: 'flex-start',
  backgroundColor: '[transparent]',
  borderRadius: 'round',
  cursor: 'pointer',
  display: 'inline-flex',
  flexShrink: 0,
  padding: '0',
  position: 'relative',
  verticalAlign: 'top',
});
