import { CARD_SECRET_MARK, SECRET_ATTRIBUTE } from './constants.ts';

export const IS_CARD_FIELD_SCRIPT = `(el) =>
  el.getAttribute('${SECRET_ATTRIBUTE}') === '${CARD_SECRET_MARK}' ||
  /(?:^|\\s)cc-(?:number|exp|csc)/i.test(el.getAttribute('autocomplete') || '')`;
