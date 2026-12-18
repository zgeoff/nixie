import type { SecretScrub } from '../types.ts';
import { buildValueForms } from './build-value-forms.ts';
import type { ValueForm } from './build-value-forms.ts';
import { scrubText } from './scrub-text.ts';

export interface SecretScrubOptions {
  // A value shorter than this is never cut, because a letter or two would cut most of any text.
  readonly minChars: number;
}

// One per host. Each bound fetch adds the value it reads, and the distribution passes every tool
// result and reply through it. A value stays known after it rotates, so an old copy is still cut.
export function createSecretScrub(options: SecretScrubOptions): SecretScrub {
  const values = new Set<string>();

  let forms: readonly ValueForm[] = [];

  const held = new Map<symbol, readonly ValueForm[]>();

  return {
    add: (value) => {
      if (value.length < options.minChars || value === '' || values.has(value)) {
        return;
      }

      values.add(value);

      forms = [...forms, ...buildValueForms(value)];
    },
    hold: (value, cardPart) => {
      // a short text would cut most of any other, and a card's code is bounded by its own form
      if (value.length < options.minChars && cardPart !== 'security-code') {
        return () => {};
      }

      const id = Symbol('held');

      held.set(id, buildValueForms(value, cardPart));

      return () => {
        held.delete(id);
      };
    },
    scrubText: (text) => {
      let cut = scrubText(text, forms);

      for (const heldForms of held.values()) {
        cut = scrubText(cut, heldForms);
      }

      return cut;
    },
  };
}
