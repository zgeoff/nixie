import type { Chord } from './parse-chord.ts';

// Chords that move focus to the address bar or the toolbar, or open a new window or tab.
const ADDRESS_BAR_CHORD = /^(?:ctrl\+[lketn]|ctrl\+shift\+n|alt\+d|alt\+shift\+t|f6)$/u;

// Whether a chord reaches the browser's own controls and not the page in its window. The guest
// refuses such a chord, and nixie refuses it before it asks anybody.
export function isAddressBarChord(chord: Chord): boolean {
  return ADDRESS_BAR_CHORD.test(chord.join('+'));
}
