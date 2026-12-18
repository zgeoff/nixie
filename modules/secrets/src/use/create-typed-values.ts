import type { ValueForm } from '../scrub/build-value-forms.ts';
import { buildValueForms } from '../scrub/build-value-forms.ts';
import type { SecretScrub } from '../types.ts';
import { findLeavingRefusal } from './find-leaving-refusal.ts';
import type { PageChecks } from './types.ts';

export interface TypedOnPage {
  readonly tab: string;
  readonly value: string;

  // the only sites a request may carry the value to
  readonly origins: readonly string[];
}

export interface HeldOnPage {
  readonly forms: readonly ValueForm[];
  readonly origins: readonly string[];
}

export interface TypedValues {
  // Knows the values until the function it returns is called.
  readonly hold: (typed: readonly TypedOnPage[]) => () => void;
  readonly checks: PageChecks;
}

interface HeldValue extends HeldOnPage {
  readonly tab: string;
  readonly release: () => void;
}

// The values that sit in nixie's own browser now, from before they are typed until the tab leaves
// the page. While one does, every result is cut of it and every request the browser makes is
// checked for it.
export function createTypedValues(scrub: SecretScrub): TypedValues {
  const held = new Set<HeldValue>();

  return {
    hold: (typed) => {
      const added = typed.map((entry) => ({
        tab: entry.tab,
        origins: entry.origins,
        forms: buildValueForms(entry.value),
        release: scrub.hold(entry.value),
      }));

      for (const entry of added) {
        held.add(entry);
      }

      return () => {
        for (const entry of added) {
          entry.release();
          held.delete(entry);
        }
      };
    },
    checks: {
      findRequestRefusal: (request) => findLeavingRefusal({ held: [...held], scrub }, request),
      findPictureRefusal: (tab) =>
        [...held].some((entry) => tab === null || entry.tab === tab)
          ? 'the page holds a secret that nixie typed, so it takes no picture until the page is left'
          : null,
    },
  };
}
