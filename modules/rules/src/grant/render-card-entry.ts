import { renderPlainValue } from '../mandate/render-plain-value.ts';
import { renderQuoted } from '../mandate/render-quoted.ts';

// The words that a task's card itself puts beside a place or a setting.
const CARD_WORD = /^(?:and|any|every|except|for|from|none|to)$/iu;

// A place's or a setting's own text on a task's card, quoted when it could read as a word of the card.
export function renderCardEntry(text: string): string {
  return CARD_WORD.test(text) ? renderQuoted(text) : renderPlainValue(text);
}
