import type { SecretScrub } from '../types.ts';
import { buildValueForms } from './build-value-forms.ts';
import type { ValueForm } from './build-value-forms.ts';
import { isTooShortToScrub } from './is-too-short-to-scrub.ts';
import { resolvePatternSet } from './resolve-pattern-set.ts';
import { scrubText } from './scrub-text.ts';

// One per host. Each use adds the value it reads, and the distribution passes every result and
// reply through it. A value stays known after it rotates, so an old copy is still scrubbed.
export function createSecretScrub(): SecretScrub {
  const values = new Set<string>();

  // apart from the values, because a code's form differs from the form of the same digits
  const codes = new Set<string>();

  // one list that only grows, so each scrub compiles only the forms added since the last
  const forms: ValueForm[] = [];

  const held = new Map<symbol, readonly ValueForm[]>();

  return {
    add: (value, cardPart) => {
      if (cardPart === 'security-code') {
        if (value === '' || codes.has(value)) {
          return;
        }

        codes.add(value);
        forms.push(...buildValueForms(value, cardPart));

        return;
      }

      // a card's number takes the forms any other value takes, and its expiry takes none
      if (cardPart === 'expiry' || isTooShortToScrub(value) || values.has(value)) {
        return;
      }

      values.add(value);
      forms.push(...buildValueForms(value));
    },
    hold: (value, cardPart) => {
      if (value === '' || isTooShortToScrub(value, cardPart)) {
        return () => {};
      }

      const id = Symbol('held');

      held.set(id, buildValueForms(value, cardPart));

      return () => {
        held.delete(id);
      };
    },
    scrubText: (text) => {
      let scrubbed = scrubText(text, forms);

      for (const heldForms of held.values()) {
        scrubbed = scrubText(scrubbed, heldForms);
      }

      return scrubbed;
    },
    prepare: () => {
      // the engine compiles a pattern on its first run, whatever the text
      for (const group of resolvePatternSet(forms).groups) {
        group.any.lastIndex = 0;

        group.any.exec('');
      }
    },
  };
}
