import type { PartHiding, SecretScrub } from '../types.ts';
import { buildHostForms } from './build-host-forms.ts';
import { buildValueForms } from './build-value-forms.ts';
import { PLAIN_MARK } from './constants.ts';
import { isTooShortToScrub } from './is-too-short-to-scrub.ts';
import { resolvePatternSet } from './resolve-pattern-set.ts';
import { scrubBytes } from './scrub-bytes.ts';
import { scrubText } from './scrub-text.ts';
import type { ValueForm } from './types.ts';

// A value with each form it is looked for in, and a mark that a later add may name.
interface KnownMark {
  text: string;
  forms: readonly ValueForm[];
  hostForms: readonly ValueForm[];
}

interface HeldForms {
  readonly forms: readonly ValueForm[];
  readonly hostForms: readonly ValueForm[];
}

const NONE: ReadonlySet<string> = new Set();

// One per host. Each use adds the value it reads, and every result and reply passes through it. A
// value stays known after it rotates, because an old copy may still work, until its owner removes it.
// The distribution's own secrets are read from alsoKnown at each scrub, so one added later counts.
export function createSecretScrub(alsoKnown: ReadonlySet<string> = NONE): SecretScrub {
  const values = new Map<string, KnownMark>();

  // apart from the values, because lone digits take another form than the same digits as text
  const loneDigits = new Map<string, KnownMark>();

  // one list that only grows, so each scrub compiles only the forms added since the last
  let forms: ValueForm[] = [];
  let hostForms: ValueForm[] = [];

  const held = new Map<symbol, HeldForms>();

  const readFrom = { size: 0 };

  const add: SecretScrub['add'] = (value, known = {}) => {
    const hide = known.hide ?? 'as-text';

    if (value === '' || hide === 'never' || isTooShortToScrub(value, hide)) {
      return;
    }

    const listed = hide === 'as-lone-digits' ? loneDigits : values;
    const mark = listed.get(value);

    if (mark !== undefined) {
      mark.text = known.mark ?? mark.text;

      return;
    }

    const owner = known.sameAs === undefined ? undefined : values.get(known.sameAs);

    const added: KnownMark = {
      text: known.mark ?? owner?.text ?? PLAIN_MARK.text,
      forms: [],
      hostForms: [],
    };

    listed.set(value, added);

    const built = buildValueForms(value, hide, added);

    added.forms = built;
    added.hostForms = buildHostForms(value, built);

    forms.push(...added.forms);
    hostForms.push(...added.hostForms);
  };

  const remove = (value: string): void => {
    if (alsoKnown.has(value)) {
      return;
    }

    for (const listed of [values, loneDigits]) {
      const known = listed.get(value);

      listed.delete(value);

      // new lists, because each one compiles on the promise that it only grows
      forms = forms.filter((form) => known?.forms.includes(form) !== true);
      hostForms = hostForms.filter((form) => known?.hostForms.includes(form) !== true);
    }
  };

  const addAlsoKnown = (): void => {
    if (alsoKnown.size === readFrom.size) {
      return;
    }

    for (const value of alsoKnown) {
      add(value);
    }

    readFrom.size = alsoKnown.size;
  };

  const buildForms = (value: string, hide?: PartHiding): readonly ValueForm[] => {
    const listed = hide === 'as-lone-digits' ? loneDigits : values;

    return buildValueForms(value, hide, listed.get(value));
  };

  return {
    add,
    remove,
    buildForms,
    hold: (value, hide) => {
      // A part is held at any length, because it is on a page now.
      if (value === '' || (hide === undefined && isTooShortToScrub(value))) {
        return () => {};
      }

      const id = Symbol('held');
      const built = buildForms(value, hide);

      held.set(id, { forms: built, hostForms: buildHostForms(value, built) });

      return () => {
        held.delete(id);
      };
    },
    scrubText: (text) => {
      addAlsoKnown();

      let scrubbed = scrubText(text, forms);

      for (const heldForms of held.values()) {
        scrubbed = scrubText(scrubbed, heldForms.forms);
      }

      return scrubbed;
    },
    isInHost: (host) => {
      addAlsoKnown();

      const lists = [hostForms, ...Array.from(held.values(), (heldForms) => heldForms.hostForms)];

      return lists.some((listed) => scrubText(host, listed) !== host);
    },
    scrubBytes: (bytes) => {
      addAlsoKnown();

      let scrubbed = scrubBytes(bytes, forms);

      for (const heldForms of held.values()) {
        scrubbed = scrubBytes(scrubbed, heldForms.forms);
      }

      return scrubbed;
    },
    prepare: () => {
      addAlsoKnown();

      // the engine compiles a pattern on its first run, whatever the text
      for (const group of resolvePatternSet(forms).groups) {
        group.any.lastIndex = 0;

        group.any.exec('');
      }
    },
  };
}
