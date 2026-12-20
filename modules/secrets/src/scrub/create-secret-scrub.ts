import type { SecretScrub } from '../types.ts';
import { buildValueForms } from './build-value-forms.ts';
import type { ValueForm } from './build-value-forms.ts';
import { isTooShortToScrub } from './is-too-short-to-scrub.ts';
import { scrubText } from './scrub-text.ts';

// One per host. Each use adds the value it reads, and the distribution passes every result and
// reply through it. A value stays known after it rotates, so an old copy is still scrubbed.
export function createSecretScrub(): SecretScrub {
  const values = new Set<string>();

  let forms: readonly ValueForm[] = [];

  const held = new Map<symbol, readonly ValueForm[]>();

  return {
    add: (value) => {
      if (isTooShortToScrub(value) || values.has(value)) {
        return;
      }

      values.add(value);

      forms = [...forms, ...buildValueForms(value)];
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
  };
}
