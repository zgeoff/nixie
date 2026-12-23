// The measures that follow the theme. A light part is drawn with a ring, and a dark one has none:
// its fill grows to the edge, so its shape differs too. Each light value repeats under _light, so a
// light part inside a dark page takes it back.
export const themed = {
  // A browser draws a border in whole pixels, so press is 2 wide and a ring of shadow adds the rest
  borderWidths: {
    picture: { value: { base: '2px', _dark: '0px', _light: '2px' } },
    press: { value: { base: '2px', _dark: '0px', _light: '2px' } },
  },

  // shows a shape of a small picture in one theme only
  opacity: {
    inDark: { value: { base: '0', _dark: '1', _light: '0' } },
    inLight: { value: { base: '1', _dark: '0', _light: '1' } },
  },

  // 2 lower in dark, so a block shows a gap under the one that rests on it
  sizes: { block: { value: { base: '42px', _dark: '40px', _light: '42px' } } },
};
