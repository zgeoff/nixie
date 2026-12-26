import type { ValueForm } from '../scrub/types.ts';
import type { PartHiding, SecretScrub } from '../types.ts';
import { findLeavingRefusal } from './find-leaving-refusal.ts';
import type { PageChecks } from './types.ts';

interface TypedOnPage {
  readonly tab: string;
  readonly value: string;

  // undefined for a value with no parts
  readonly hide: PartHiding | undefined;

  // the tab takes no click, scroll, picture or download while the page holds it
  readonly holdsTab: boolean;

  // it is kept sealed, so nixie knows it only while it is here
  readonly isSealed: boolean;

  // the only sites a request may carry the value to
  readonly origins: readonly string[];
}

export interface HeldOnPage {
  readonly forms: readonly ValueForm[];
  readonly origins: readonly string[];
}

export interface PageHold {
  // the page's fields are empty, so acts on the tab are safe again
  readonly freeTab: () => void;

  // the tab left the page, so nothing of the values is on it
  readonly release: () => void;
}

export interface TypedValues {
  // Knows the values until they are released.
  readonly hold: (typed: readonly TypedOnPage[]) => PageHold;

  // The forms of every value on the tab's page now.
  readonly listForms: (tab: string) => readonly ValueForm[];
  readonly checks: PageChecks;
}

interface HeldValue extends HeldOnPage {
  readonly tab: string;
  readonly release: () => void;
}

// The values that sit in nixie's own browser now, from before they are typed until the tab leaves
// the page. While one does, every result is scrubbed of it and every request the browser makes is
// checked for it.
export function createTypedValues(scrub: SecretScrub): TypedValues {
  const held = new Set<HeldValue>();
  const heldTabs = new Map<symbol, string>();
  const sealed = new Map<symbol, string>();

  const findTabRefusal = (tab: string | null): string | null =>
    [...heldTabs.values()].some((holding) => tab === null || holding === tab)
      ? 'the tab holds a secret that nixie typed, so pictures, clicks, scrolls and downloads wait until the secret is gone'
      : null;

  return {
    hold: (typed) => {
      const added = typed.map((entry) => ({
        tab: entry.tab,
        origins: entry.origins,
        forms: scrub.buildForms(entry.value, entry.hide),
        release: scrub.hold(entry.value, entry.hide),
      }));

      for (const entry of added) {
        held.add(entry);
      }

      const id = Symbol('typed');
      const holding = typed.find((entry) => entry.holdsTab);

      if (holding !== undefined) {
        heldTabs.set(id, holding.tab);
      }

      const opened = typed.find((entry) => entry.isSealed);

      if (opened !== undefined) {
        sealed.set(id, opened.tab);
      }

      const freeTab = (): void => {
        heldTabs.delete(id);
      };

      return {
        freeTab,
        release: () => {
          freeTab();

          sealed.delete(id);

          for (const entry of added) {
            entry.release();
            held.delete(entry);
          }
        },
      };
    },
    listForms: (tab) =>
      [...held].filter((entry) => entry.tab === tab).flatMap((entry) => entry.forms),
    checks: {
      findRequestRefusal: (request) => findLeavingRefusal({ held: [...held], scrub }, request),
      findTabRefusal,
      findPictureRefusal: (tab) =>
        findTabRefusal(tab) ??
        ([...sealed.values()].some((holding) => tab === null || holding === tab)
          ? 'the tab holds a sealed secret that nixie typed, so pictures wait until the tab leaves the page'
          : null),
    },
  };
}
