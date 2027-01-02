import { cva } from '../styled-system/css';

// The face of what you type in a field.
export const controlFontStyles = cva({
  variants: {
    font: {
      // The frame sets the words face on every control, so the code face needs the stronger selector.
      code: { '&&&': { fontFamily: 'mono', fontSize: { base: '14px', _touch: '16px' } } },
      words: {},
    },
  },
});
