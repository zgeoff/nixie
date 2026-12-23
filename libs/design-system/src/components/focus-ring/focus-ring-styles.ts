import { css } from '@heynixie/styled-system';

// The ring around a part that has keyboard focus. It follows the part's own corners.
export const focusRingStyles = css({
  _focusVisible: {
    outlineColor: 'border.focus',
    outlineOffset: '3',
    outlineStyle: 'solid',
    outlineWidth: '[3px]',
  },
});
